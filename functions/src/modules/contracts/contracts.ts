import { createHash, randomBytes } from 'crypto';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { HttpsError } from 'firebase-functions/v2/https';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { TimePeriod } from '@models/booking/interfaces';
import { periodsOverlap } from '../../../../models/booking/booking-availability';
import { reservationOverlaps, runScheduleTransaction, samePeriod, validBookingSlot } from '../booking/common/booking-schedule.common';
import moment = require('moment-timezone');
import { createAdminEndpoint, createAuthEndpoint } from '../../shared/http';
import { getUser } from '../auth/common/auth.common';
import { escapeMailText } from '../mail/common/mail.common';
import { CONTRACT_TEMPLATE } from './contract-template';
import { isCalendarDate, isMinor, isTestSigningEnabled } from './test-signing';
import { contractTemplateText as templateText, programContractText } from './program-draft';

const firestore = getFirestore();
const templatesCollection = firestore.collection('contractTemplates');
const contractsCollection = firestore.collection('contracts');
const signaturesCollection = firestore.collection('contractSignatures');
const invitationsCollection = firestore.collection('contractInvitations');
const contractEventsCollection = firestore.collection('contractEvents');
const consentsCollection = firestore.collection('consents');

const sha256 = (value: string): string =>
  createHash('sha256').update(value, 'utf8').digest('hex');

const sha256Buffer = (value: Buffer): string =>
  createHash('sha256').update(value).digest('hex');

const hashToken = (token: string): string =>
  createHash('sha256').update(token, 'utf8').digest('hex');

const assertDraftOnly = (): void => {
  throw new HttpsError('failed-precondition', 'Underskrift og nye samtykker er ikke tilgængelige endnu');
};

const assertTestSigningEnabled = (): void => {
  if (!isTestSigningEnabled()) {
    throw new HttpsError(
      'failed-precondition',
      'Underskrift og samtykker er kun tilgængelige i det lokale testmiljø',
    );
  }
};

const getContractsBucket = () => isTestSigningEnabled()
  ? getStorage().bucket('demo-tbfitness.appspot.com')
  : getStorage().bucket();

export const getContractTemplates = createAdminEndpoint(async (req, res) => {
  const snapshot = await templatesCollection.get();
  res.json(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
});

export const ensureContractTemplate = createAdminEndpoint(async (req, res, user) => {
  const templateRef = templatesCollection.doc(CONTRACT_TEMPLATE.id);
  const now = new Date().toISOString();
  await firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(templateRef);
    if (snapshot.exists) {
      const saved = snapshot.data();
      if (saved?.acceptedDocumentText !== templateText ||
          saved.sha256 !== sha256(templateText) ||
          saved.version !== CONTRACT_TEMPLATE.version ||
          saved.status !== CONTRACT_TEMPLATE.status ||
          saved.title !== CONTRACT_TEMPLATE.title) {
        throw new HttpsError('failed-precondition', 'Kontraktversionen stemmer ikke med skabelonen');
      }
      return;
    }
    transaction.create(templateRef, {
      version: CONTRACT_TEMPLATE.version,
      status: CONTRACT_TEMPLATE.status,
      title: CONTRACT_TEMPLATE.title,
      acceptedDocumentText: templateText,
      sha256: sha256(templateText),
      createdAt: now,
      updatedAt: now,
      createdBy: user.uid,
    });
  });
  res.json({
    id: templateRef.id,
    version: CONTRACT_TEMPLATE.version,
    status: CONTRACT_TEMPLATE.status,
    sha256: sha256(templateText),
  });
});

export const getMyContracts = createAuthEndpoint(async (req, res, user) => {
  const profile = isTestSigningEnabled() ? await getUser(user.uid) : undefined;
  const birthDate = profile?.dateOfBirth;
  const guardianTestAvailable = isCalendarDate(birthDate) &&
    birthDate <= moment().tz('Europe/Copenhagen').format('YYYY-MM-DD') && isMinor(birthDate);
  const snapshot = await contractsCollection
    .where('customerId', '==', user.uid)
    .get();
  const contracts = await Promise.all(snapshot.docs.map(async (doc) => {
    const data = doc.data();
    const program = data.status === 'draft' && typeof data.trainingProgramId === 'string' &&
      data.trainingProgramId && !data.trainingProgramId.includes('/')
      ? (await firestore.collection('trainingPrograms').doc(data.trainingProgramId).get()).data()
      : undefined;
    const adminApproved = data.status !== 'draft' ||
      (program?.customerId === user.uid && program.contractId === doc.id && program.approvedContractId === doc.id);
    let testSigningAttempt;
    let guardianTestArchiveAvailable = false;
    if (isTestSigningEnabled() && data.status === 'test_signing') {
      const signature = (await signaturesCollection.doc(`${doc.id}-test-customer`).get()).data();
      if (signature?.status === 'test_pending_pdf' && signature.signerUid === user.uid) {
        testSigningAttempt = {
          fullName: signature.fullName,
          healthConsent: signature.consentChoices?.health,
        };
      }
    }
    if (isTestSigningEnabled() && data.status === 'superseded' && data.testOnly === true &&
        !data.pdfStoragePath) {
      const signature = (await signaturesCollection.doc(`${doc.id}-test-guardian`).get()).data();
      guardianTestArchiveAvailable = signature?.status === 'test_signed' && signature.testOnly === true &&
        signature.customerId === user.uid && signature.contractId === doc.id;
    }
    return {
      id: doc.id,
      ...data,
      adminApproved,
      testSigningAvailable: isTestSigningEnabled() && !guardianTestAvailable && adminApproved,
      guardianTestAvailable: guardianTestAvailable && adminApproved,
      guardianTestArchiveAvailable,
      ...(testSigningAttempt ? { testSigningAttempt } : {}),
    };
  }));
  res.json(contracts);
});

export const createContract = createAuthEndpoint(async (req, res, user) => {
  const body = req.body as {
    bookingId?: unknown;
    trainingProgramId?: unknown;
    startDate?: unknown;
    endDate?: unknown;
    monthlyPriceOre?: unknown;
    totalPriceOre?: unknown;
    includedSessions?: unknown;
    programName?: unknown;
  };
  if (CONTRACT_TEMPLATE.status !== 'draft') {
    throw new HttpsError('failed-precondition', 'Kontraktskabelonen er ikke aktiv');
  }

  const profile = await getUser(user.uid);
  const authUser = await getAuth().getUser(user.uid);
  if (!authUser.emailVerified) {
    throw new HttpsError('failed-precondition', 'Din e-mailadresse skal bekræftes før underskrift');
  }
  const fullName = `${profile.firstName ?? ''} ${profile.lastName ?? ''}`.trim();
  if (!fullName) {
    throw new HttpsError('failed-precondition', 'Dit fulde navn mangler');
  }
  if (typeof body.startDate !== 'string' || typeof body.endDate !== 'string') {
    throw new HttpsError('invalid-argument', 'Forløbets start- og slutdato er påkrævet');
  }
  if (body.bookingId !== undefined) {
    if (typeof body.bookingId !== 'string' || !body.bookingId || body.bookingId.includes('/')) {
      throw new HttpsError('invalid-argument', 'Bookingens id er ugyldigt');
    }
    const booking = (await firestore.collection('bookings').doc(body.bookingId).get()).data();
    if (!booking || booking.uid !== user.uid || booking.bookingKind === 'single') {
      throw new HttpsError('failed-precondition', 'Denne booking kan ikke knyttes til en kontrakt');
    }
  }

  const contractRef = contractsCollection.doc();
  const acceptedDocumentText = [
    templateText,
    `\n\nKunde- og forløbsoplysninger:
Fulde navn: ${fullName}
Fødselsdato: ${profile.dateOfBirth ?? 'Ikke oplyst'}
E-mail: ${authUser.email ?? ''}
Telefonnummer: ${profile.phoneNumber ?? ''}
Valgt træningsforløb: ${typeof body.programName === 'string' ? body.programName : ''}
Antal træningstimer: ${typeof body.includedSessions === 'number' ? body.includedSessions : 'Ikke relevant'}
Månedlig pris i øre: ${typeof body.monthlyPriceOre === 'number' ? body.monthlyPriceOre : 'Ikke oplyst'}
Samlet pris i øre: ${typeof body.totalPriceOre === 'number' ? body.totalPriceOre : 'Ikke oplyst'}
Startdato: ${body.startDate}
Slutdato: ${body.endDate}
Kontrakt-ID: ${contractRef.id}\n`,
  ].join('');

  const now = new Date().toISOString();
  const contract = {
    customerId: user.uid,
    bookingId: typeof body.bookingId === 'string' ? body.bookingId : null,
    trainingProgramId: typeof body.trainingProgramId === 'string' ? body.trainingProgramId : null,
    templateId: CONTRACT_TEMPLATE.id,
    templateVersion: CONTRACT_TEMPLATE.version,
    status: 'draft',
    acceptedDocumentText,
    sha256: sha256(acceptedDocumentText),
    createdAt: now,
    updatedAt: now,
  };
  await contractRef.create(contract);
  res.json({ id: contractRef.id, ...contract });
});

export const createProgramContractDraft = createAdminEndpoint(async (req, res, user) => {
  const body = req.body as {
    trainingProgramId?: unknown; startDate?: unknown; endDate?: unknown; replacesContractId?: unknown;
  };
  const programId = typeof body?.trainingProgramId === 'string' ? body.trainingProgramId.trim() : '';
  const replacesId = typeof body?.replacesContractId === 'string' ? body.replacesContractId.trim() : '';
  if (!programId || programId.includes('/') ||
      (body.replacesContractId !== undefined && (!replacesId || replacesId.includes('/'))) ||
      !isCalendarDate(body.startDate) || !isCalendarDate(body.endDate) || body.endDate < body.startDate) {
    throw new HttpsError('invalid-argument', 'Vælg et forløb og gyldige start- og slutdatoer');
  }
  const startDate = body.startDate;
  const endDate = body.endDate;
  const programRef = firestore.collection('trainingPrograms').doc(programId);
  const contractRef = contractsCollection.doc();
  const result = await runScheduleTransaction(async (transaction) => {
    const program = (await transaction.get(programRef)).data();
    if (!program || program.kind !== 'quote-draft-v1' ||
        program.status !== 'pending' || program.priceStatus !== 'proposed' ||
        typeof program.customerId !== 'string' || !program.customerId || program.customerId.includes('/') ||
        typeof program.firstBookingId !== 'string' || !program.firstBookingId ||
        program.firstBookingId.includes('/')) {
      throw new HttpsError('failed-precondition', 'Det afventende forløb er ugyldigt');
    }
    if (program.bookingReviewRequired === true) {
      throw new HttpsError('failed-precondition', 'Den første booking kræver administrativ gennemgang');
    }
    let existing: FirebaseFirestore.DocumentData | undefined;
    if (program.contractId) {
      if (typeof program.contractId !== 'string' || program.contractId.includes('/')) {
        throw new HttpsError('failed-precondition', 'Forløbets kontrakt er ugyldig');
      }
      existing = (await transaction.get(contractsCollection.doc(program.contractId))).data();
      if (existing?.status === 'draft' && existing.trainingProgramId === programId &&
          existing.customerId === program.customerId && existing.bookingId === program.firstBookingId &&
          existing.startDate === startDate && existing.endDate === endDate &&
          (!replacesId || replacesId === program.contractId || existing.replacesContractId === replacesId)) {
        return { id: program.contractId };
      }
      const replaceableTestGuardian = isTestSigningEnabled() && existing?.testOnly === true &&
        (existing.status === 'test_awaiting_guardian' || existing.status === 'test_guardian_signed');
      if (!replacesId || replacesId !== program.contractId ||
          (existing?.status !== 'draft' && !replaceableTestGuardian) ||
          existing.trainingProgramId !== programId || existing.customerId !== program.customerId ||
          existing.bookingId !== program.firstBookingId) {
        throw new HttpsError('failed-precondition', 'Forløbets kontraktkladde er ændret eller kan ikke erstattes');
      }
    } else if (replacesId) {
      throw new HttpsError('failed-precondition', 'Forløbets kontraktkladde findes ikke længere');
    }
    if (existing) {
      const booking = (await transaction.get(firestore.collection('bookings').doc(program.firstBookingId))).data();
      const testGuardianBooking = isTestSigningEnabled() && booking?.status === 'awaiting_guardian' &&
        ((booking.testGuardianContractId === replacesId && existing.testOnly === true &&
          (existing.status === 'test_awaiting_guardian' || existing.status === 'test_guardian_signed')) ||
         (booking.testGuardianPending === true && !booking.testGuardianContractId && existing.status === 'draft'));
      if (!booking || booking.uid !== program.customerId ||
          (booking.status !== 'confirmed' && !testGuardianBooking) ||
          booking.trainingProgramId !== programId) {
        throw new HttpsError('failed-precondition', 'Den tilknyttede booking er ikke længere gyldig');
      }
      const previousSuffix = `Startdato: ${existing.startDate}\nSlutdato: ${existing.endDate}\nKontrakt-ID: ${replacesId}\n`;
      if (!isCalendarDate(existing.startDate) || !isCalendarDate(existing.endDate) ||
          typeof existing.acceptedDocumentText !== 'string' ||
          !existing.acceptedDocumentText.endsWith(previousSuffix) ||
          existing.sha256 !== sha256(existing.acceptedDocumentText) ||
          typeof existing.templateId !== 'string' || typeof existing.templateVersion !== 'string') {
        throw new HttpsError('failed-precondition', 'Den eksisterende kontraktkladde er ugyldig');
      }
      const acceptedDocumentText = existing.acceptedDocumentText.slice(0, -previousSuffix.length) +
        `Startdato: ${startDate}\nSlutdato: ${endDate}\nKontrakt-ID: ${contractRef.id}\n`;
      const now = new Date().toISOString();
      transaction.create(contractRef, {
        customerId: program.customerId,
        bookingId: program.firstBookingId,
        trainingProgramId: programId,
        templateId: existing.templateId,
        templateVersion: existing.templateVersion,
        status: 'draft',
        startDate,
        endDate,
        acceptedDocumentText,
        sha256: sha256(acceptedDocumentText),
        replacesContractId: replacesId,
        createdBy: user.uid,
        createdAt: now,
        updatedAt: now,
      });
      transaction.update(contractsCollection.doc(replacesId), {
        status: 'superseded', supersededByContractId: contractRef.id, updatedAt: now,
      });
      if (testGuardianBooking) {
        transaction.update(firestore.collection('bookings').doc(program.firstBookingId), {
          testGuardianContractId: contractRef.id, contractId: contractRef.id, updatedAt: now,
        });
      } else {
        transaction.update(firestore.collection('bookings').doc(program.firstBookingId), {
          contractId: contractRef.id, updatedAt: now,
        });
      }
      transaction.update(programRef, {
        contractId: contractRef.id, approvedContractId: FieldValue.delete(),
        approvedAt: FieldValue.delete(), approvedBy: FieldValue.delete(), updatedAt: now,
      });
      return { id: contractRef.id };
    }
    const [bookingSnapshot, profileSnapshot] = await Promise.all([
      transaction.get(firestore.collection('bookings').doc(program.firstBookingId)),
      transaction.get(firestore.collection('users').doc(program.customerId)),
    ]);
    const booking = bookingSnapshot.data();
    const profile = profileSnapshot.data();
    const price = program.priceSnapshot;
    const testGuardianBooking = isTestSigningEnabled() && booking?.status === 'awaiting_guardian' &&
      booking.testGuardianPending === true && !booking.testGuardianContractId;
    if (!booking || booking.uid !== program.customerId ||
        (booking.status !== 'confirmed' && !testGuardianBooking) ||
        booking.trainingProgramId !== programId || !profile ||
        typeof program.serviceName !== 'string' || !program.serviceName ||
        !price || typeof price !== 'object' ||
        !Number.isSafeInteger(price.sessions) || price.sessions <= 0 ||
        !Number.isSafeInteger(price.months) || price.months < 1 || price.months > 12 ||
        !Number.isSafeInteger(price.totalPriceOre) || price.totalPriceOre < 0 ||
        !Array.isArray(price.monthlyPaymentsOre) || price.monthlyPaymentsOre.length !== price.months ||
        price.monthlyPaymentsOre.some((amount: unknown) =>
          typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 0) ||
        price.monthlyPaymentsOre.reduce((sum: number, amount: number) => sum + amount, 0) !== price.totalPriceOre) {
      throw new HttpsError('failed-precondition', 'Forløb, booking eller prisoplysninger er ugyldige');
    }
    const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
    const fullName = `${text(profile.firstName)} ${text(profile.lastName)}`.trim();
    if (!fullName) throw new HttpsError('failed-precondition', 'Kundens navn mangler');
    const acceptedDocumentText = programContractText({
      fullName, dateOfBirth: text(profile.dateOfBirth), email: text(profile.email),
      phoneNumber: text(profile.phoneNumber), serviceName: program.serviceName, price,
      startDate, endDate, contractId: contractRef.id,
    });
    const now = new Date().toISOString();
    const contract = {
      customerId: program.customerId,
      bookingId: program.firstBookingId,
      trainingProgramId: programId,
      templateId: CONTRACT_TEMPLATE.id,
      templateVersion: CONTRACT_TEMPLATE.version,
      status: 'draft',
      startDate,
      endDate,
      acceptedDocumentText,
      sha256: sha256(acceptedDocumentText),
      createdBy: user.uid,
      createdAt: now,
      updatedAt: now,
    };
    transaction.create(contractRef, contract);
    transaction.update(firestore.collection('bookings').doc(program.firstBookingId), {
      contractId: contractRef.id, updatedAt: now,
    });
    transaction.update(programRef, { contractId: contractRef.id, updatedAt: now });
    return { id: contractRef.id };
  });
  res.json(result);
});

export const signContract = createAuthEndpoint(async (req, res, user) => {
  assertTestSigningEnabled();
  const body = req.body as {
    contractId?: unknown;
    fullName?: unknown;
    accepted?: unknown;
    idempotencyKey?: unknown;
    consents?: unknown;
  };
  const contractId = typeof body.contractId === 'string' ? body.contractId.trim() : '';
  if (!contractId || contractId.includes('/')) {
    throw new HttpsError('invalid-argument', 'Kontraktens id er ugyldigt');
  }
  const idempotencyKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim() : '';
  if (idempotencyKey.length < 8 || idempotencyKey.length > 128) {
    throw new HttpsError('invalid-argument', 'Underskriftsnøglen er ugyldig');
  }
  if (body.accepted !== true) {
    throw new HttpsError('failed-precondition', 'Kontrakten skal accepteres aktivt');
  }
  if (typeof body.fullName !== 'string' || body.fullName.trim().length < 2) {
    throw new HttpsError('invalid-argument', 'Underskriverens fulde navn er påkrævet');
  }
  const fullName = body.fullName.trim();
  const consents = body.consents as { health?: unknown } | undefined;
  if (consents?.health !== 'granted' && consents?.health !== 'declined') {
    throw new HttpsError('invalid-argument', 'Vælg særskilt, om du giver samtykke til helbredsoplysninger');
  }
  const authUser = await getAuth().getUser(user.uid);
  if (!authUser.emailVerified || !authUser.email) {
    throw new HttpsError('failed-precondition', 'Din e-mailadresse skal være bekræftet');
  }
  const profile = await getUser(user.uid);
  const expectedName = `${profile.firstName ?? ''} ${profile.lastName ?? ''}`.trim();
  if (fullName.localeCompare(expectedName, 'da') !== 0) {
    throw new HttpsError('invalid-argument', 'Det fulde navn skal matche kundens profil');
  }
  if (isMinor(profile.dateOfBirth)) {
    throw new HttpsError('failed-precondition', 'Værgeunderskrift er ikke tilgængelig i denne testfase');
  }

  const contractRef = contractsCollection.doc(contractId);
  const signatureRef = signaturesCollection.doc(`${contractId}-test-customer`);
  const healthConsentRef = consentsCollection.doc(`${contractId}-test-health`);
  const attempt = await firestore.runTransaction(async (transaction) => {
    const [contractSnapshot, signatureSnapshot] = await Promise.all([
      transaction.get(contractRef),
      transaction.get(signatureRef),
    ]);
    if (!contractSnapshot.exists) {
      throw new HttpsError('not-found', 'Kontrakten blev ikke fundet');
    }
    const contract = contractSnapshot.data() as FirebaseFirestore.DocumentData;
    if (contract.customerId !== user.uid) {
      throw new HttpsError('permission-denied', 'Kontrakten tilhører ikke denne bruger');
    }
    if (signatureSnapshot.exists) {
      const signature = signatureSnapshot.data() as FirebaseFirestore.DocumentData;
      if (signature.signerUid !== user.uid) {
        throw new HttpsError('permission-denied', 'Underskriften tilhører en anden bruger');
      }
      if (signature.status === 'test_signed' && contract.status === 'test_signed' &&
          typeof contract.pdfSha256 === 'string') {
        return { completed: true, pdfSha256: contract.pdfSha256 };
      }
      if (signature.status !== 'test_pending_pdf' || contract.status !== 'test_signing' ||
          signature.fullName !== fullName || signature.verifiedEmail !== authUser.email ||
          signature.consentChoices?.health !== consents.health) {
        throw new HttpsError('failed-precondition', 'Det igangværende testunderskriftsforsøg kan ikke ændres');
      }
      if (typeof signature.acceptedDocumentText !== 'string' ||
          signature.acceptedDocumentText !== contract.acceptedDocumentText ||
          sha256(signature.acceptedDocumentText) !== signature.documentSha256 ||
          signature.documentSha256 !== contract.sha256) {
        throw new HttpsError('failed-precondition', 'Den gemte testkontrakt stemmer ikke med underskriften');
      }
      return {
        completed: false,
        contract: { ...contract, signedAt: signature.signedAt },
        signature,
      };
    }
    if (contract.status !== 'draft' || contract.templateVersion !== CONTRACT_TEMPLATE.version) {
      throw new HttpsError('failed-precondition', 'Kun en aktuel kontraktkladde kan underskrives i test');
    }
    const documentText = String(contract.acceptedDocumentText ?? '');
    const documentSha = sha256(documentText);
    if (documentSha !== contract.sha256 ||
        !documentText.includes(`Fulde navn: ${expectedName}`) ||
        !documentText.includes(`E-mail: ${authUser.email}`)) {
      throw new HttpsError('failed-precondition', 'Kontraktens kundeoplysninger eller hash er ændret');
    }
    if (typeof contract.trainingProgramId !== 'string' || typeof contract.bookingId !== 'string') {
      throw new HttpsError('failed-precondition', 'Kontrakten mangler et tilknyttet kundeforløb og en booking');
    }
    const programRef = firestore.collection('trainingPrograms').doc(contract.trainingProgramId);
    const bookingRef = firestore.collection('bookings').doc(contract.bookingId);
    const [programSnapshot, bookingSnapshot] = await Promise.all([
      transaction.get(programRef),
      transaction.get(bookingRef),
    ]);
    const program = programSnapshot.data();
    const booking = bookingSnapshot.data();
    if (!program || program.customerId !== user.uid || program.kind !== 'quote-draft-v1' ||
        program.status !== 'pending' || program.priceStatus !== 'proposed' ||
        program.approvedContractId !== contractId ||
        program.firstBookingId !== contract.bookingId || program.contractId !== contractId ||
        program.bookingReviewRequired === true || !booking || booking.uid !== user.uid ||
        booking.status !== 'confirmed' || booking.trainingProgramId !== contract.trainingProgramId) {
      throw new HttpsError('failed-precondition', 'Kundeforløbets første booking skal være bekræftet og gennemgået');
    }
    const now = new Date().toISOString();
    const signature = {
      contractId,
      customerId: user.uid,
      bookingId: contract.bookingId,
      trainingProgramId: contract.trainingProgramId,
      templateVersion: contract.templateVersion,
      acceptedDocumentText: documentText,
      signerUid: user.uid,
      signerRole: 'customer',
      fullName,
      verifiedEmail: authUser.email,
      authenticationMethod: 'firebase-email-password-test',
      signedAt: now,
      documentSha256: documentSha,
      status: 'test_pending_pdf',
      testOnly: true,
      idempotencyKey,
      consentChoices: { health: consents.health },
      history: [{ type: 'test_signing_started', at: now, uid: user.uid }],
    };
    transaction.update(contractRef, {
      status: 'test_signing',
      testOnly: true,
      updatedAt: now,
    });
    transaction.create(signatureRef, signature);
    return { completed: false, contract: { ...contract, signedAt: now }, signature };
  });

  if (attempt.completed) {
    res.json({ id: contractId, status: 'test_signed', pdfSha256: attempt.pdfSha256 });
    return;
  }

  const { contract, signature } = attempt;
  const healthConsent = signature.consentChoices?.health;
  if (healthConsent !== 'granted' && healthConsent !== 'declined') {
    throw new HttpsError('failed-precondition', 'Det gemte testsamtykke er ugyldigt');
  }
  let pdfBuffer: Buffer;
  try {
    pdfBuffer = await generateContractPdf(contractId, contract, fullName, authUser.email, healthConsent, true);
  } catch (error) {
    console.error('Testkontraktens PDF kunne ikke genereres', error);
    throw new HttpsError('internal', 'Testunderskriften er gemt, men PDF’en kunne ikke genereres. Prøv igen.');
  }
  const pdfSha = sha256Buffer(pdfBuffer);
  const storagePath = `contracts-test/${user.uid}/${contractId}/contract-v${CONTRACT_TEMPLATE.version}-${randomBytes(16).toString('hex')}.pdf`;
  const downloadToken = randomBytes(32).toString('hex');
  const file = getContractsBucket().file(storagePath);
  try {
    await file.save(pdfBuffer, {
      contentType: 'application/pdf',
      preconditionOpts: { ifGenerationMatch: 0 },
      metadata: {
        contentDisposition: `attachment; filename="TBFitness-testkontrakt-${contractId}.pdf"`,
        metadata: {
          contractId,
          contractVersion: CONTRACT_TEMPLATE.version,
          testOnly: 'true',
          firebaseStorageDownloadTokens: downloadToken,
        },
      },
    });
  } catch (error) {
    console.error('Testkontraktens PDF kunne ikke gemmes i Storage-emulatoren', error);
    throw new HttpsError('internal', 'Testunderskriften er gemt, men PDF’en kunne ikke arkiveres. Prøv igen.');
  }
  const healthConsentStatus = healthConsent === 'granted'
    ? 'test_granted'
    : 'test_declined';
  const archivedPdfSha = await firestore.runTransaction(async (transaction) => {
    const [contractSnapshot, signatureSnapshot, healthConsentSnapshot] = await Promise.all([
      transaction.get(contractRef),
      transaction.get(signatureRef),
      transaction.get(healthConsentRef),
    ]);
    if (!contractSnapshot.exists || !signatureSnapshot.exists) {
      throw new HttpsError('failed-precondition', 'Testunderskriften kunne ikke færdiggøres');
    }
    const currentContract = contractSnapshot.data() as FirebaseFirestore.DocumentData;
    const currentSignature = signatureSnapshot.data() as FirebaseFirestore.DocumentData;
    if (currentSignature.signerUid !== user.uid || currentContract.customerId !== user.uid) {
      throw new HttpsError('permission-denied', 'Underskriften tilhører en anden bruger');
    }
    if (currentSignature.fullName !== fullName || currentSignature.verifiedEmail !== authUser.email ||
        currentSignature.signedAt !== signature.signedAt ||
        currentSignature.consentChoices?.health !== healthConsent ||
        typeof currentSignature.acceptedDocumentText !== 'string' ||
        currentSignature.acceptedDocumentText !== currentContract.acceptedDocumentText ||
        sha256(currentSignature.acceptedDocumentText) !== currentSignature.documentSha256 ||
        currentSignature.documentSha256 !== currentContract.sha256) {
      throw new HttpsError('failed-precondition', 'Kontrakten blev ændret, mens PDF’en blev arkiveret');
    }
    if (currentSignature.status === 'test_signed' && currentContract.status === 'test_signed' &&
        typeof currentContract.pdfSha256 === 'string' &&
        currentSignature.pdfSha256 === currentContract.pdfSha256 &&
        typeof currentContract.pdfStoragePath === 'string') {
      return currentContract.pdfSha256;
    }
    if (currentSignature.status !== 'test_pending_pdf' || currentContract.status !== 'test_signing' ||
        healthConsentSnapshot.exists) {
      throw new HttpsError('failed-precondition', 'Kontrakten blev ændret, mens PDF’en blev arkiveret');
    }
    const now = new Date().toISOString();
    transaction.update(contractRef, {
      status: 'test_signed',
      testOnly: true,
      signedAt: currentSignature.signedAt,
      signerId: user.uid,
      pdfStoragePath: storagePath,
      pdfSha256: pdfSha,
      updatedAt: now,
    });
    transaction.update(signatureRef, {
      status: 'test_signed',
      pdfSha256: pdfSha,
      history: FieldValue.arrayUnion({ type: 'test_pdf_archived', at: now, uid: user.uid }),
    });
    transaction.create(healthConsentRef, {
      customerId: user.uid,
      contractId,
      type: 'health',
      testOnly: true,
      status: healthConsentStatus,
      decidedAt: currentSignature.signedAt,
      documentSha256: currentSignature.documentSha256,
      signatureId: signatureRef.id,
      details: { contractVersion: currentContract.templateVersion },
      history: [{
        status: healthConsentStatus,
        at: currentSignature.signedAt,
        source: 'test-contract-signing',
      }],
      createdAt: currentSignature.signedAt,
      updatedAt: now,
    });
    const eventRef = contractEventsCollection.doc();
    transaction.create(eventRef, {
      contractId,
      customerId: user.uid,
      type: 'test_signed',
      at: now,
      actorUid: user.uid,
      documentSha256: currentSignature.documentSha256,
      pdfSha256: pdfSha,
    });
    return pdfSha;
  });
  res.json({
    id: contractId,
    status: 'test_signed',
    pdfSha256: archivedPdfSha,
  });
});

export const registerConsent = createAuthEndpoint(async (req, res, user) => {
  assertDraftOnly();
  const body = req.body as {
    contractId?: unknown;
    type?: unknown;
    granted?: unknown;
    details?: unknown;
  };
  const type = body.type;
  if (
    type !== 'health'
    && type !== 'image_video'
    && type !== 'guardian'
    && type !== 'start_before_cooling_off'
  ) {
    throw new HttpsError('invalid-argument', 'Samtykketype er ugyldig');
  }
  if (body.granted !== true) {
    throw new HttpsError('invalid-argument', 'Samtykket skal afgives aktivt');
  }
  if (body.details !== undefined && (
    typeof body.details !== 'object'
    || body.details === null
    || Array.isArray(body.details)
  )) {
    throw new HttpsError('invalid-argument', 'Samtykkedetaljerne er ugyldige');
  }
  const now = new Date().toISOString();
  const consentRef = firestore.collection('consents').doc();
  await consentRef.create({
    customerId: user.uid,
    contractId: typeof body.contractId === 'string' ? body.contractId : null,
    type,
    status: 'granted',
    grantedAt: now,
    details: body.details ?? {},
    createdAt: now,
    updatedAt: now,
  });
  res.json({ id: consentRef.id, status: 'granted', type });
});

export const revokeConsent = createAuthEndpoint(async (req, res, user) => {
  const consentId = String((req.body as { consentId?: unknown })?.consentId ?? '').trim();
  if (!consentId || consentId.includes('/')) {
    throw new HttpsError('invalid-argument', 'Samtykkets id er ugyldigt');
  }
  const consentRef = firestore.collection('consents').doc(consentId);
  const status = await firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(consentRef);
    if (!snapshot.exists) {
      throw new HttpsError('not-found', 'Samtykket blev ikke fundet');
    }
    const consent = snapshot.data();
    if (consent?.customerId !== user.uid) {
      throw new HttpsError('permission-denied', 'Samtykket tilhører ikke denne bruger');
    }
    if (consent.testMinorRole) {
      throw new HttpsError('failed-precondition', 'Testvalget skal ændres af den person, der afgav det');
    }
    if (consent.status !== 'granted' && consent.status !== 'test_granted') {
      throw new HttpsError('failed-precondition', 'Kun et aktivt samtykke kan tilbagekaldes');
    }
    const now = new Date().toISOString();
    const nextStatus = consent.status === 'test_granted' ? 'test_revoked' : 'revoked';
    transaction.update(consentRef, {
      status: nextStatus,
      revokedAt: now,
      updatedAt: now,
      history: FieldValue.arrayUnion({ status: nextStatus, at: now, source: 'customer-revocation' }),
    });
    return nextStatus;
  });
  res.json({ id: consentId, status });
});

export const getMyConsents = createAuthEndpoint(async (req, res, user) => {
  const snapshot = await firestore.collection('consents')
    .where('customerId', '==', user.uid)
    .get();
  res.json(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
});

export const recordMinorTestHealthChoice = createAuthEndpoint(async (req, res, user) => {
  assertTestSigningEnabled();
  const body = req.body as Record<string, unknown> | undefined;
  if (!body || Object.keys(body).some((key) => !['contractId', 'role', 'choice'].includes(key)) ||
      typeof body.contractId !== 'string' || !body.contractId.trim() || body.contractId.includes('/') ||
      (body.role !== 'customer' && body.role !== 'guardian') ||
      (body.choice !== 'granted' && body.choice !== 'declined' && body.choice !== 'revoked')) {
    throw new HttpsError('invalid-argument', 'Testvalget er ugyldigt; helbredsoplysninger må ikke indtastes');
  }
  const contractId = body.contractId.trim();
  const role = body.role;
  const choice = body.choice;
  const authUser = await getAuth().getUser(user.uid);
  if (choice !== 'revoked' && (!authUser.emailVerified || !authUser.email)) {
    throw new HttpsError('failed-precondition', 'Din e-mail skal være bekræftet');
  }
  const contractRef = contractsCollection.doc(contractId);
  const signatureRef = signaturesCollection.doc(`${contractId}-test-guardian`);
  const consentRef = consentsCollection.doc(`${contractId}-test-minor-health-${role}`);
  const status = await firestore.runTransaction(async (transaction) => {
    const [contractSnapshot, signatureSnapshot, consentSnapshot] = await Promise.all([
      transaction.get(contractRef), transaction.get(signatureRef), transaction.get(consentRef),
    ]);
    const contract = contractSnapshot.data();
    const signature = signatureSnapshot.data();
    const previous = consentSnapshot.data();
    if (!contract || contract.testOnly !== true ||
        (contract.status !== 'test_guardian_signed' && !(choice === 'revoked' && contract.status === 'superseded')) ||
        !signature || signature.testOnly !== true || signature.status !== 'test_signed' ||
        signature.signerRole !== 'guardian' ||
        signature.contractId !== contractId || signature.customerId !== contract.customerId ||
        signature.documentSha256 !== contract.sha256 ||
        typeof signature.acceptedDocumentText !== 'string' ||
        signature.acceptedDocumentText !== contract.acceptedDocumentText ||
        sha256(signature.acceptedDocumentText) !== contract.sha256 ||
        typeof contract.customerId !== 'string' || !contract.customerId || contract.customerId.includes('/')) {
      throw new HttpsError('failed-precondition', 'Testaftalen eller værgens underskrift er ugyldig');
    }
    const actorUid = role === 'customer' ? contract.customerId : signature.signerUid;
    if (actorUid !== user.uid) {
      throw new HttpsError('permission-denied', 'Du kan kun ændre dit eget testvalg');
    }
    if (previous && (previous.testOnly !== true || previous.type !== 'health' ||
        previous.testMinorRole !== role || previous.actorUid !== user.uid ||
        previous.contractId !== contractId || previous.customerId !== contract.customerId)) {
      throw new HttpsError('failed-precondition', 'Det gemte testvalg er ugyldigt');
    }
    const next = `test_${choice}`;
    if (previous?.status === next) return next;
    if (choice === 'revoked' && previous?.status !== 'test_granted') {
      throw new HttpsError('failed-precondition', 'Kun et aktivt testvalg kan tilbagekaldes');
    }
    if (choice !== 'revoked') {
      const customer = (await transaction.get(firestore.collection('users').doc(contract.customerId))).data();
      if (!customer || !isMinor(customer.dateOfBirth)) {
        throw new HttpsError('failed-precondition', 'Testvalget kræver en kunde under 18 år');
      }
    }
    const now = new Date().toISOString();
    const event = { status: next, at: now, uid: user.uid };
    if (previous) {
      transaction.update(consentRef, {
        status: next, decidedAt: now, updatedAt: now,
        history: FieldValue.arrayUnion(event),
      });
    } else {
      transaction.create(consentRef, {
        customerId: contract.customerId, contractId, type: 'health', testOnly: true,
        testMinorRole: role, actorUid: user.uid, status: next, details: {},
        decidedAt: now, createdAt: now, updatedAt: now, history: [event],
      });
    }
    return next;
  });
  res.json({ id: consentRef.id, status });
});

export const getMyGuardianTestHealthChoices = createAuthEndpoint(async (_req, res, user) => {
  assertTestSigningEnabled();
  const signatures = await signaturesCollection.where('signerUid', '==', user.uid).get();
  const choices = await Promise.all(signatures.docs
    .filter((doc) => {
      const data = doc.data();
      return data.testOnly === true && data.signerRole === 'guardian' && data.status === 'test_signed' &&
        typeof data.contractId === 'string' && data.contractId && !data.contractId.includes('/') &&
        doc.id === `${data.contractId}-test-guardian`;
    })
    .map(async (doc) => {
      const signature = doc.data();
      const contract = (await contractsCollection.doc(signature.contractId).get()).data();
      if (!contract || contract.testOnly !== true ||
          (contract.status !== 'test_guardian_signed' && contract.status !== 'superseded') ||
          contract.customerId !== signature.customerId || contract.sha256 !== signature.documentSha256) {
        throw new HttpsError('failed-precondition', 'En værgetestaftale kunne ikke bekræftes');
      }
      const consent = (await consentsCollection.doc(`${signature.contractId}-test-minor-health-guardian`).get()).data();
      if (consent && (consent.actorUid !== user.uid || consent.contractId !== signature.contractId ||
          consent.customerId !== signature.customerId || consent.testOnly !== true ||
          consent.testMinorRole !== 'guardian' ||
          !['test_granted', 'test_declined', 'test_revoked'].includes(consent.status))) {
        throw new HttpsError('failed-precondition', 'Et værgetestvalg kunne ikke bekræftes');
      }
      return {
        contractId: signature.contractId,
        contractStatus: contract.status,
        status: consent?.status ?? 'not_decided',
      };
    }));
  res.json(choices);
});

export const createGuardianInvitation = createAuthEndpoint(async (req, res, user) => {
  assertTestSigningEnabled();
  const profile = await getUser(user.uid);
  if (!isMinor(profile.dateOfBirth)) {
    throw new HttpsError('failed-precondition', 'Værgeinvitation kræver en kunde under 18 år');
  }
  const authUser = await getAuth().getUser(user.uid);
  if (!authUser.emailVerified || !authUser.email) {
    throw new HttpsError('failed-precondition', 'Kundens e-mail skal være bekræftet');
  }
  const body = req.body as {
    contractId?: unknown;
    guardianName?: unknown;
    guardianEmail?: unknown;
    guardianPhone?: unknown;
    relation?: unknown;
    payer?: unknown;
  };
  const contractId = typeof body.contractId === 'string' ? body.contractId.trim() : '';
  const guardianName = typeof body.guardianName === 'string' ? body.guardianName.trim() : '';
  const guardianEmail = typeof body.guardianEmail === 'string'
    ? body.guardianEmail.trim().toLowerCase()
    : '';
  const guardianPhone = typeof body.guardianPhone === 'string' ? body.guardianPhone.trim() : '';
  const relation = typeof body.relation === 'string' ? body.relation.trim() : '';
  if (
    !contractId || contractId.includes('/') || guardianName.length < 2 || guardianName.length > 120
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guardianEmail) || guardianEmail.length > 254
    || guardianPhone.length < 3 || guardianPhone.length > 40 || relation.length < 2 || relation.length > 100
    || (body.payer !== 'guardian' && body.payer !== 'customer')
  ) {
    throw new HttpsError('invalid-argument', 'Værgens oplysninger er ufuldstændige');
  }
  if (guardianEmail === authUser.email.toLowerCase()) {
    throw new HttpsError('invalid-argument', 'Værgen skal bruge en anden e-mailadresse end kunden');
  }
  const payer = body.payer;
  const contractRef = contractsCollection.doc(contractId);
  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const invitationRef = invitationsCollection.doc();
  const mailRef = firestore.collection('emulator-mail').doc();
  await firestore.runTransaction(async (transaction) => {
    const contract = (await transaction.get(contractRef)).data();
    if (!contract || contract.customerId !== user.uid) {
      throw new HttpsError('not-found', 'Kontrakten blev ikke fundet');
    }
    if ((contract.status !== 'draft' &&
         !(contract.status === 'test_awaiting_guardian' && contract.testOnly === true)) ||
        contract.templateVersion !== CONTRACT_TEMPLATE.version ||
        typeof contract.acceptedDocumentText !== 'string' ||
        sha256(contract.acceptedDocumentText) !== contract.sha256 ||
        typeof contract.trainingProgramId !== 'string' || contract.trainingProgramId.includes('/') ||
        typeof contract.bookingId !== 'string' || contract.bookingId.includes('/')) {
      throw new HttpsError('failed-precondition', 'Kontraktkladden er ugyldig eller kan ikke inviteres');
    }
    const customerName = `${profile.firstName ?? ''} ${profile.lastName ?? ''}`.trim();
    if (!customerName || !contract.acceptedDocumentText.includes(`Fulde navn: ${customerName}`) ||
        !contract.acceptedDocumentText.includes(`Fødselsdato: ${profile.dateOfBirth}`) ||
        !contract.acceptedDocumentText.includes(`E-mail: ${authUser.email}`)) {
      throw new HttpsError('failed-precondition', 'Kundens profil stemmer ikke med kontraktkladden');
    }
    const program = (await transaction.get(firestore.collection('trainingPrograms').doc(contract.trainingProgramId))).data();
    const bookingRef = firestore.collection('bookings').doc(contract.bookingId);
    const booking = (await transaction.get(bookingRef)).data();
    if (!program || program.customerId !== user.uid || program.kind !== 'quote-draft-v1' ||
        program.status !== 'pending' || program.priceStatus !== 'proposed' ||
        program.approvedContractId !== contractId ||
        program.contractId !== contractId || program.firstBookingId !== contract.bookingId ||
        program.bookingReviewRequired === true || !booking || booking.uid !== user.uid ||
        booking.trainingProgramId !== contract.trainingProgramId ||
        (booking.status !== 'confirmed' &&
         !(booking.status === 'awaiting_guardian' &&
           (booking.testGuardianContractId === contractId ||
            (booking.testGuardianPending === true && !booking.testGuardianContractId)))) ||
        !validBookingSlot(booking.date, booking.timePeriod as TimePeriod)) {
      throw new HttpsError('failed-precondition', 'Den første booking eller forløbet kræver gennemgang');
    }
    const now = new Date().toISOString();
    const url = `http://localhost:4200/booking/guardian/${token}`;
    transaction.create(invitationRef, {
      contractId, customerId: user.uid, guardianName, guardianEmail, guardianPhone, relation, payer,
      role: 'guardian', tokenHash: hashToken(token), expiresAt, status: 'test_pending',
      testOnly: true, documentSha256: contract.sha256,
      bookingDate: booking.date, bookingPeriod: booking.timePeriod, createdAt: now,
    });
    transaction.create(mailRef, {
      to: guardianEmail, invitationId: invitationRef.id, subject: 'TEST: Invitation til værgeunderskrift',
      html: `<p>Hej ${escapeMailText(guardianName)}</p><p>Dette er kun en lokal test og ikke en juridisk aftale.</p>` +
        `<p><a href="${url}">Åbn testinvitationen</a></p><p>Linket udløber ${expiresAt}.</p>`,
      createdAt: now,
    });
    transaction.update(contractRef, {
      status: 'test_awaiting_guardian', testOnly: true, testGuardianInvitationId: invitationRef.id, updatedAt: now,
    });
    transaction.update(bookingRef, {
      status: 'awaiting_guardian', testGuardianContractId: contractId, updatedAt: now,
    });
  });
  res.json({ id: invitationRef.id, status: 'test_pending', expiresAt });
});

export const getGuardianContract = createAuthEndpoint(async (req, res, user) => {
  res.set('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    throw new HttpsError('invalid-argument', 'Brug POST til at åbne invitationen');
  }
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  if (!token) {
    throw new HttpsError('invalid-argument', 'Invitationslinket er ugyldigt');
  }
  const authUser = await getAuth().getUser(user.uid);
  if (!authUser.emailVerified || !authUser.email) {
    throw new HttpsError('failed-precondition', 'Værgens e-mail skal være bekræftet');
  }
  const snapshot = await invitationsCollection
    .where('tokenHash', '==', hashToken(token))
    .limit(1)
    .get();
  if (snapshot.empty) {
    throw new HttpsError('not-found', 'Invitationslinket blev ikke fundet');
  }
  const invitation = snapshot.docs[0];
  const data = invitation.data();
  const expiresAt = typeof data.expiresAt === 'string' ? Date.parse(data.expiresAt) : NaN;
  const testInvitation = data.status === 'test_pending' && data.testOnly === true;
  if (
    (data.status !== 'pending' && !testInvitation)
    || (testInvitation && !isTestSigningEnabled())
    || !Number.isFinite(expiresAt)
    || expiresAt <= Date.now()
  ) {
    throw new HttpsError('failed-precondition', 'Invitationslinket er udløbet eller afsluttet');
  }
  if (
    typeof data.guardianEmail !== 'string'
    || authUser.email.toLowerCase() !== data.guardianEmail.toLowerCase()
  ) {
    throw new HttpsError('permission-denied', 'Log ind med værgens inviterede e-mailadresse');
  }
  const contractSnapshot = await contractsCollection.doc(String(data.contractId)).get();
  const contract = contractSnapshot.data();
  if (!contract ||
      (testInvitation && (contract.status !== 'test_awaiting_guardian' ||
        contract.testGuardianInvitationId !== invitation.id || contract.sha256 !== data.documentSha256 ||
        typeof contract.acceptedDocumentText !== 'string' ||
        sha256(contract.acceptedDocumentText) !== data.documentSha256))) {
    throw new HttpsError('not-found', 'Kontrakten blev ikke fundet');
  }
  res.json({
    invitationId: invitation.id,
    contractId: data.contractId,
    guardianName: data.guardianName,
    guardianEmail: data.guardianEmail,
    contractText: contract.acceptedDocumentText ?? '',
    ...(testInvitation ? { testSigningAvailable: true, relation: data.relation, payer: data.payer } : {}),
  });
});

export const signGuardianContract = createAuthEndpoint(async (req, res, user) => {
  assertTestSigningEnabled();
  const body = req.body as {
    invitationId?: unknown;
    token?: unknown;
    fullName?: unknown;
    accepted?: unknown;
    hasAuthority?: unknown;
  };
  const invitationId = typeof body.invitationId === 'string' ? body.invitationId.trim() : '';
  const token = typeof body.token === 'string' ? body.token.trim() : '';
  const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
  if (!invitationId || invitationId.includes('/') || !token || fullName.length < 2 ||
      body.accepted !== true || body.hasAuthority !== true) {
    throw new HttpsError('invalid-argument', 'Underskriftens oplysninger er ufuldstændige');
  }
  const authUser = await getAuth().getUser(user.uid);
  if (!authUser.emailVerified || !authUser.email) {
    throw new HttpsError('failed-precondition', 'Værgens e-mail skal være bekræftet');
  }
  const invitationRef = invitationsCollection.doc(invitationId);
  const contractId = await runScheduleTransaction(async (transaction) => {
    const snapshot = await transaction.get(invitationRef);
    if (!snapshot.exists) {
      throw new HttpsError('not-found', 'Invitationslinket blev ikke fundet');
    }
    const invitation = snapshot.data();
    if (!invitation || invitation.testOnly !== true || invitation.tokenHash !== hashToken(token)) {
      throw new HttpsError('failed-precondition', 'Invitationslinket er udløbet eller ugyldigt');
    }
    if (authUser.email.toLowerCase() !== String(invitation.guardianEmail).toLowerCase()) {
      throw new HttpsError('permission-denied', 'Underskriveren skal bruge værgens e-mailkonto');
    }
    if (fullName.localeCompare(String(invitation.guardianName), 'da') !== 0) {
      throw new HttpsError('invalid-argument', 'Værgens navn skal matche invitationen');
    }
    if (typeof invitation.contractId !== 'string' || invitation.contractId.includes('/')) {
      throw new HttpsError('failed-precondition', 'Invitationens kontrakt er ugyldig');
    }
    const contractRef = contractsCollection.doc(String(invitation.contractId));
    const contractSnapshot = await transaction.get(contractRef);
    const contract = contractSnapshot.data();
    if (!contract) {
      throw new HttpsError('not-found', 'Kontrakten blev ikke fundet');
    }
    if (invitation.status === 'test_signed' && invitation.guardianUid === user.uid &&
        contract.status === 'test_guardian_signed' && contract.testGuardianInvitationId === invitationId) {
      return invitation.contractId;
    }
    const expiresAt = typeof invitation.expiresAt === 'string' ? Date.parse(invitation.expiresAt) : NaN;
    if (invitation.status !== 'test_pending' || !Number.isFinite(expiresAt) || expiresAt <= Date.now() ||
        contract.status !== 'test_awaiting_guardian' || contract.testOnly !== true ||
        contract.testGuardianInvitationId !== invitationId || contract.customerId !== invitation.customerId ||
        typeof contract.acceptedDocumentText !== 'string' ||
        sha256(contract.acceptedDocumentText) !== invitation.documentSha256 ||
        contract.sha256 !== invitation.documentSha256 ||
        typeof invitation.customerId !== 'string' || !invitation.customerId || invitation.customerId.includes('/') ||
        typeof contract.bookingId !== 'string' || contract.bookingId.includes('/') ||
        typeof contract.trainingProgramId !== 'string' || contract.trainingProgramId.includes('/')) {
      throw new HttpsError('failed-precondition', 'Invitationen eller kontrakten er ændret eller udløbet');
    }
    const [programSnapshot, bookingSnapshot, customerSnapshot] = await Promise.all([
      transaction.get(firestore.collection('trainingPrograms').doc(contract.trainingProgramId)),
      transaction.get(firestore.collection('bookings').doc(contract.bookingId)),
      transaction.get(firestore.collection('users').doc(invitation.customerId)),
    ]);
    const program = programSnapshot.data();
    const booking = bookingSnapshot.data();
    const customer = customerSnapshot.data();
    if (!customer || !isMinor(customer.dateOfBirth) ||
        !contract.acceptedDocumentText.includes(`Fødselsdato: ${customer.dateOfBirth}`)) {
      throw new HttpsError('failed-precondition', 'Kundens alder eller kontraktoplysninger er ændret');
    }
    if (!program || program.customerId !== invitation.customerId || program.status !== 'pending' ||
        program.kind !== 'quote-draft-v1' || program.priceStatus !== 'proposed' ||
        program.approvedContractId !== invitation.contractId ||
        program.firstBookingId !== contract.bookingId || program.contractId !== invitation.contractId ||
        program.bookingReviewRequired === true || !booking || booking.uid !== invitation.customerId ||
        booking.trainingProgramId !== contract.trainingProgramId || booking.status !== 'awaiting_guardian' ||
        booking.testGuardianContractId !== invitation.contractId ||
        booking.date !== invitation.bookingDate || !validBookingSlot(booking.date, booking.timePeriod as TimePeriod) ||
        !validBookingSlot(invitation.bookingDate, invitation.bookingPeriod as TimePeriod) ||
        !samePeriod(booking.timePeriod as TimePeriod, invitation.bookingPeriod as TimePeriod)) {
      throw new HttpsError('failed-precondition', 'Den første booking eller forløbet kræver gennemgang');
    }
    const lock = firestore.collection('booking-schedule-locks').doc(booking.date as string);
    const start = moment.tz(
      `${booking.date} ${String(booking.timePeriod.start.hour).padStart(2, '0')}:` +
        `${String(booking.timePeriod.start.minute).padStart(2, '0')}`,
      'YYYY-MM-DD HH:mm', true, 'Europe/Copenhagen',
    );
    if (!start.isValid() || !start.isAfter(moment())) {
      throw new HttpsError('failed-precondition', 'Den første booking er startet eller ligger i fortiden');
    }
    await transaction.get(lock);
    const existing = await transaction.get(firestore.collection('bookings').where('date', '==', booking.date));
    const reservations = await transaction.get(firestore.collection('bookingReservations')
      .where('date', '==', booking.date).where('status', '==', 'active'));
    const period = booking.timePeriod as TimePeriod;
    if (existing.docs.some((doc) => doc.id !== contract.bookingId &&
        doc.data().status !== 'cancelled' && doc.data().status !== 'expired' &&
        periodsOverlap(period, doc.data().timePeriod as TimePeriod)) ||
        reservations.docs.some((doc) => reservationOverlaps(doc.data(), period, moment()))) {
      throw new HttpsError('already-exists', 'Tidsrummet er ikke længere ledigt');
    }
    const now = new Date().toISOString();
    transaction.set(lock, { updatedAt: new Date() });
    transaction.update(invitationRef, {
      status: 'test_signed',
      guardianUid: user.uid,
      signedAt: now,
      signedName: fullName,
      updatedAt: now,
    });
    transaction.update(contractRef, {
      status: 'test_guardian_signed',
      testGuardianSignedAt: now,
      updatedAt: now,
    });
    transaction.create(signaturesCollection.doc(`${String(invitation.contractId)}-test-guardian`), {
      contractId: invitation.contractId,
      customerId: invitation.customerId,
      bookingId: contract.bookingId,
      trainingProgramId: contract.trainingProgramId,
      templateVersion: contract.templateVersion,
      acceptedDocumentText: contract.acceptedDocumentText,
      signerUid: user.uid,
      signerRole: 'guardian',
      fullName,
      verifiedEmail: authUser.email,
      authenticationMethod: 'firebase-email-password-test',
      signedAt: now,
      documentSha256: invitation.documentSha256,
      relation: invitation.relation,
      payer: invitation.payer,
      hasAuthority: true,
      status: 'test_signed',
      testOnly: true,
      history: [{ type: 'test_guardian_signed', at: now, uid: user.uid }],
    });
    transaction.create(contractEventsCollection.doc(), {
      contractId: invitation.contractId, customerId: invitation.customerId,
      type: 'test_guardian_signed', actorUid: user.uid, at: now, documentSha256: invitation.documentSha256,
    });
    return invitation.contractId;
  });
  const pdfSha256 = await archiveGuardianTestPdf(contractId, user.uid);
  res.json({ status: 'test_signed', pdfSha256 });
});

export const archiveGuardianTestContract = createAuthEndpoint(async (req, res, user) => {
  assertTestSigningEnabled();
  const contractId = typeof req.body?.contractId === 'string' ? req.body.contractId.trim() : '';
  if (!contractId || contractId.includes('/')) {
    throw new HttpsError('invalid-argument', 'Kontraktens id er ugyldigt');
  }
  const pdfSha256 = await archiveGuardianTestPdf(contractId, user.uid, true);
  res.json({ status: 'test_signed', pdfSha256 });
});

const archiveGuardianTestPdf = async (
  contractId: string,
  actorUid: string,
  customerOnly = false,
): Promise<string> => {
  const contractRef = contractsCollection.doc(contractId);
  const signatureRef = signaturesCollection.doc(`${contractId}-test-guardian`);
  const load = async (transaction: FirebaseFirestore.Transaction) => {
    const [contractSnapshot, signatureSnapshot] = await Promise.all([
      transaction.get(contractRef), transaction.get(signatureRef),
    ]);
    const contract = contractSnapshot.data();
    const signature = signatureSnapshot.data();
    if (!contract || !signature ||
        (contract.status !== 'test_guardian_signed' && contract.status !== 'superseded') || contract.testOnly !== true ||
        signature.status !== 'test_signed' || signature.testOnly !== true ||
        signature.signerRole !== 'guardian' || signature.contractId !== contractId ||
        signature.customerId !== contract.customerId || signature.bookingId !== contract.bookingId ||
        signature.trainingProgramId !== contract.trainingProgramId || signature.templateVersion !== contract.templateVersion ||
        typeof signature.acceptedDocumentText !== 'string' || signature.acceptedDocumentText !== contract.acceptedDocumentText ||
        sha256(signature.acceptedDocumentText) !== signature.documentSha256 || signature.documentSha256 !== contract.sha256 ||
        typeof signature.fullName !== 'string' || typeof signature.verifiedEmail !== 'string' ||
        typeof signature.signedAt !== 'string' || !Number.isFinite(Date.parse(signature.signedAt)) ||
        signature.signedAt !== contract.testGuardianSignedAt || signature.hasAuthority !== true ||
        typeof signature.relation !== 'string' || (signature.payer !== 'guardian' && signature.payer !== 'customer')) {
      throw new HttpsError('failed-precondition', 'Den gemte værgetestunderskrift eller kontrakt er ugyldig');
    }
    if (customerOnly ? contract.customerId !== actorUid : signature.signerUid !== actorUid) {
      throw new HttpsError('permission-denied', 'Testkontrakten tilhører en anden bruger');
    }
    if ((contract.pdfSha256 !== undefined || contract.pdfStoragePath !== undefined || signature.pdfSha256 !== undefined) &&
        (typeof contract.pdfSha256 !== 'string' || typeof contract.pdfStoragePath !== 'string' ||
         signature.pdfSha256 !== contract.pdfSha256)) {
      throw new HttpsError('failed-precondition', 'Test-PDF’ens arkivoplysninger er ugyldige');
    }
    return { contract, signature };
  };
  const attempt = await firestore.runTransaction(load);
  if (typeof attempt.contract.pdfSha256 === 'string') return attempt.contract.pdfSha256;
  const { signature, contract } = attempt;
  let bytes: Buffer;
  try {
    bytes = await generateContractPdf(contractId, { ...contract, signedAt: signature.signedAt },
      signature.fullName, signature.verifiedEmail, null, true,
      { relation: signature.relation, payer: signature.payer });
  } catch (error) {
    console.error('Værgens test-PDF kunne ikke genereres', error);
    throw new HttpsError('internal', 'Testunderskriften er gemt, men PDF’en kunne ikke genereres. Prøv igen.');
  }
  const pdfSha256 = sha256Buffer(bytes);
  const storagePath = `contracts-test/${contract.customerId}/${contractId}/guardian-${randomBytes(16).toString('hex')}.pdf`;
  const downloadToken = randomBytes(32).toString('hex');
  try {
    await getContractsBucket().file(storagePath).save(bytes, {
      contentType: 'application/pdf',
      preconditionOpts: { ifGenerationMatch: 0 },
      metadata: {
        contentDisposition: `attachment; filename="TBFitness-testkontrakt-${contractId}.pdf"`,
        metadata: { contractId, testOnly: 'true', firebaseStorageDownloadTokens: downloadToken },
      },
    });
  } catch (error) {
    console.error('Værgens test-PDF kunne ikke arkiveres', error);
    throw new HttpsError('internal', 'Testunderskriften er gemt, men PDF’en kunne ikke arkiveres. Prøv igen.');
  }
  return firestore.runTransaction(async (transaction) => {
    const current = await load(transaction);
    for (const field of ['fullName', 'verifiedEmail', 'signedAt', 'documentSha256', 'acceptedDocumentText',
      'relation', 'payer', 'signerUid']) {
      if (current.signature[field] !== signature[field]) {
        throw new HttpsError('failed-precondition', 'Testunderskriften blev ændret under arkivering');
      }
    }
    if (typeof current.contract.pdfSha256 === 'string') return current.contract.pdfSha256;
    const now = new Date().toISOString();
    transaction.update(contractRef, { pdfSha256, pdfStoragePath: storagePath, updatedAt: now });
    transaction.update(signatureRef, {
      pdfSha256, history: FieldValue.arrayUnion({ type: 'test_pdf_archived', at: now, uid: actorUid }),
    });
    transaction.create(contractEventsCollection.doc(), {
      contractId, customerId: contract.customerId, type: 'test_guardian_pdf_archived',
      actorUid, at: now, documentSha256: signature.documentSha256, pdfSha256,
    });
    return pdfSha256;
  });
};

export const getContractDownloadUrl = createAuthEndpoint(async (req, res, user) => {
  const contractId = String((req.body as { contractId?: unknown })?.contractId ?? '').trim();
  if (!contractId || contractId.includes('/')) {
    throw new HttpsError('invalid-argument', 'Kontraktens id er ugyldigt');
  }
  const contractSnapshot = await contractsCollection.doc(contractId).get();
  if (!contractSnapshot.exists) {
    throw new HttpsError('not-found', 'Kontrakten blev ikke fundet');
  }
  const contract = contractSnapshot.data();
  const profile = await getUser(user.uid);
  if (contract?.customerId !== user.uid && !profile.admin) {
    throw new HttpsError('permission-denied', 'Kontrakten tilhører ikke denne bruger');
  }
  const isSupersededGuardianTest = contract?.status === 'superseded' && contract.testOnly === true;
  if (contract?.status !== 'signed' && contract?.status !== 'test_signed' &&
      contract?.status !== 'test_guardian_signed' && !isSupersededGuardianTest) {
    throw new HttpsError('failed-precondition', 'Kun en arkiveret underskrevet kontrakt kan hentes');
  }
  if ((contract.status === 'test_signed' || contract.status === 'test_guardian_signed' ||
      isSupersededGuardianTest) && !isTestSigningEnabled()) {
    throw new HttpsError('failed-precondition', 'Testkontrakten kan kun hentes i det lokale testmiljø');
  }
  if (isSupersededGuardianTest) {
    const signature = (await signaturesCollection.doc(`${contractId}-test-guardian`).get()).data();
    if (!signature || signature.testOnly !== true || signature.status !== 'test_signed' ||
        signature.contractId !== contractId || signature.customerId !== contract.customerId ||
        typeof contract.pdfSha256 !== 'string' || signature.pdfSha256 !== contract.pdfSha256 ||
        signature.documentSha256 !== contract.sha256 ||
        typeof signature.acceptedDocumentText !== 'string' ||
        signature.acceptedDocumentText !== contract.acceptedDocumentText ||
        sha256(signature.acceptedDocumentText) !== contract.sha256) {
      throw new HttpsError('failed-precondition', 'Den erstattede testkontrakts PDF er ikke arkiveret');
    }
  }
  if (typeof contract?.pdfStoragePath !== 'string') {
    throw new HttpsError('failed-precondition', 'PDF-filen er endnu ikke genereret');
  }
  const file = getContractsBucket().file(contract.pdfStoragePath);
  if (isTestSigningEnabled()) {
    const [metadata] = await file.getMetadata();
    const token = metadata.metadata?.firebaseStorageDownloadTokens;
    if (typeof token !== 'string' || !token) {
      throw new HttpsError('failed-precondition', 'Test-PDF’ens downloadlink er ikke tilgængeligt');
    }
    const bucket = encodeURIComponent(file.bucket.name);
    const object = encodeURIComponent(contract.pdfStoragePath);
    const url = `http://${process.env.FIREBASE_STORAGE_EMULATOR_HOST}/v0/b/${bucket}/o/${object}?alt=media&token=${encodeURIComponent(token)}`;
    res.json({ url });
    return;
  }
  const [url] = await file.getSignedUrl({
    action: 'read',
    expires: Date.now() + 10 * 60 * 1000,
  });
  res.json({ url, expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString() });
});

const generateContractPdf = async (
  contractId: string,
  contract: FirebaseFirestore.DocumentData,
  signerName: string,
  signerEmail: string,
  healthConsent: 'granted' | 'declined' | null,
  testOnly: boolean,
  guardian?: { relation: string; payer: 'guardian' | 'customer' },
): Promise<Buffer> => {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const signedAt = new Date(String(contract.signedAt ?? new Date().toISOString()));
  pdf.setCreationDate(signedAt);
  pdf.setModificationDate(signedAt);
  let page = pdf.addPage();
  const { width, height } = page.getSize();
  const margin = 48;
  let y = height - margin;
  if (!testOnly) {
    try {
      const logoResponse = await fetch('https://tbfitness.dk/Tobias_Bastholm_Fitness_Logo.png');
      if (logoResponse.ok) {
        const logoBytes = Buffer.from(await logoResponse.arrayBuffer());
        const logo = await pdf.embedPng(logoBytes);
        const logoScale = Math.min(1, 180 / logo.width);
        page.drawImage(logo, {
          x: width - margin - logo.width * logoScale,
          y: height - margin - logo.height * logoScale,
          width: logo.width * logoScale,
          height: logo.height * logoScale,
        });
      }
    } catch {
      // The contract remains valid without the optional logo.
    }
  }
  const addText = (text: string, size = 10, isBold = false): void => {
    const selectedFont = isBold ? bold : font;
    const lines = text.replace(/\r/g, '').split('\n');
    for (const line of lines) {
      if (y < 70) {
        page = pdf.addPage();
        y = height - margin;
      }
      const maxChars = Math.max(20, Math.floor((width - margin * 2) / (size * 0.52)));
      const wrapped = wrapText(line || ' ', maxChars);
      for (const wrappedLine of wrapped) {
        if (y < 70) {
          page = pdf.addPage();
          y = height - margin;
        }
        let x = margin;
        const segments = wrappedLine.split('☐');
        segments.forEach((segment, index) => {
          if (segment) {
            page.drawText(segment, { x, y, size, font: selectedFont, color: rgb(0.1, 0.1, 0.1) });
            x += selectedFont.widthOfTextAtSize(segment, size);
          }
          if (index < segments.length - 1) {
            const boxSize = size * 0.8;
            const gap = size * 0.15;
            page.drawRectangle({
              x: x + gap,
              y: y + size * 0.1,
              width: boxSize,
              height: boxSize,
              borderColor: rgb(0.1, 0.1, 0.1),
              borderWidth: Math.max(0.5, size * 0.06),
            });
            x += boxSize + gap * 2;
          }
        });
        y -= size * 1.45;
      }
    }
  };
  addText('TBFitness', 20, true);
  addText('Forløbsaftale og samtykkeerklæring', 16, true);
  if (testOnly) addText('TEST - IKKE JURIDISK GYLDIG', 12, true);
  addText(`Kontrakt-ID: ${contractId}`);
  addText(`Kontraktversion: ${CONTRACT_TEMPLATE.version}`);
  addText(`Status: ${testOnly ? 'testunderskrift' : 'underskrevet'} - v${CONTRACT_TEMPLATE.version}`);
  addText(`Underskriver: ${signerName}`);
  if (guardian) addText('Underskriverens rolle: Værge');
  addText(`Bekræftet e-mail: ${signerEmail}`);
  addText(`Underskrevet: ${contract.signedAt ?? new Date().toISOString()}`);
  y -= 12;
  addText('Testvalg ved underskrift (historisk):', 10, true);
  if (guardian) {
    addText(`Relation: ${guardian.relation}`);
    addText(`Oplyst betalingsansvar: ${guardian.payer === 'guardian' ? 'Værgen' : 'Kunden'}`);
    addText('Værgen har til testformål erklæret ret til at indgå aftalen.');
  }
  addText(`Helbredssamtykke: ${healthConsent === null ? 'Ikke indhentet' : healthConsent === 'granted' ? 'Givet' : 'Afslået'}`);
  addText('Billede- og videosamtykke: Ikke indhentet');
  addText('Skabelonens afkrydsningsfelter nedenfor viser ikke kundens testvalg.');
  addText('Senere ændringer fremgår af samtykkeoversigten.');
  y -= 12;
  addText(String(contract.acceptedDocumentText ?? ''), 9);
  addText(`SHA-256 af accepteret dokument: ${String(contract.sha256 ?? '')}`, 8, true);
  return Buffer.from(await pdf.save());
};

const wrapText = (text: string, maxChars: number): string[] => {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (!word) continue;
    if ((current ? `${current} ${word}` : word).length <= maxChars) {
      current = current ? `${current} ${word}` : word;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [''];
};
