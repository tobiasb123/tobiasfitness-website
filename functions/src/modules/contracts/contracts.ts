import { createHash, randomBytes } from 'crypto';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { HttpsError } from 'firebase-functions/v2/https';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { createAdminEndpoint, createAuthEndpoint } from '../../shared/http';
import { getUser } from '../auth/common/auth.common';
import { sendMail } from '../mail/common/mail.common';
import { CONTRACT_TEMPLATE } from './contract-template';

const firestore = getFirestore();
const templatesCollection = firestore.collection('contractTemplates');
const contractsCollection = firestore.collection('contracts');
const signaturesCollection = firestore.collection('contractSignatures');
const invitationsCollection = firestore.collection('contractInvitations');

const sha256 = (value: string): string =>
  createHash('sha256').update(value, 'utf8').digest('hex');

const sha256Buffer = (value: Buffer): string =>
  createHash('sha256').update(value).digest('hex');

const hashToken = (token: string): string =>
  createHash('sha256').update(token, 'utf8').digest('hex');

const templateText = `${CONTRACT_TEMPLATE.title}\n\nVERSION ${CONTRACT_TEMPLATE.version}\nAFVENTER JURIDISK GENNEMGANG\n\n${CONTRACT_TEMPLATE.sections
  .map(([heading, text]) => `${heading}\n${text}`)
  .join('\n\n')}`;

const assertDraftOnly = (): void => {
  throw new HttpsError('failed-precondition', 'Underskrift og nye samtykker er ikke tilgængelige endnu');
};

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
  const snapshot = await contractsCollection
    .where('customerId', '==', user.uid)
    .get();
  res.json(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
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

const isCalendarDate = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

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
  const result = await firestore.runTransaction(async (transaction) => {
    const program = (await transaction.get(programRef)).data();
    if (!program || program.kind !== 'quote-draft-v1' ||
        program.status !== 'pending' || program.priceStatus !== 'proposed' ||
        typeof program.customerId !== 'string' || !program.customerId || program.customerId.includes('/') ||
        typeof program.firstBookingId !== 'string' || !program.firstBookingId ||
        program.firstBookingId.includes('/')) {
      throw new HttpsError('failed-precondition', 'Det afventende forløb er ugyldigt');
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
      if (!replacesId || replacesId !== program.contractId || existing?.status !== 'draft' ||
          existing.trainingProgramId !== programId || existing.customerId !== program.customerId ||
          existing.bookingId !== program.firstBookingId) {
        throw new HttpsError('failed-precondition', 'Forløbets kontraktkladde er ændret eller kan ikke erstattes');
      }
    } else if (replacesId) {
      throw new HttpsError('failed-precondition', 'Forløbets kontraktkladde findes ikke længere');
    }
    if (existing) {
      const booking = (await transaction.get(firestore.collection('bookings').doc(program.firstBookingId))).data();
      if (!booking || booking.uid !== program.customerId || booking.status !== 'confirmed' ||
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
      transaction.update(programRef, { contractId: contractRef.id, updatedAt: now });
      return { id: contractRef.id };
    }
    const [bookingSnapshot, profileSnapshot] = await Promise.all([
      transaction.get(firestore.collection('bookings').doc(program.firstBookingId)),
      transaction.get(firestore.collection('users').doc(program.customerId)),
    ]);
    const booking = bookingSnapshot.data();
    const profile = profileSnapshot.data();
    const price = program.priceSnapshot;
    if (!booking || booking.uid !== program.customerId || booking.status !== 'confirmed' ||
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
    const acceptedDocumentText = [
      templateText,
      `\n\nKunde- og forløbsoplysninger (kladde):
Fulde navn: ${fullName}
Fødselsdato: ${text(profile.dateOfBirth) || 'Ikke oplyst'}
E-mail: ${text(profile.email) || 'Ikke oplyst'}
Telefonnummer: ${text(profile.phoneNumber) || 'Ikke oplyst'}
Valgt træningsforløb: ${program.serviceName}
Antal træningstimer: ${price.sessions}
Månedsbeløb i øre: ${price.monthlyPaymentsOre.join(', ')}
Samlet pris i øre: ${price.totalPriceOre}
Startdato: ${startDate}
Slutdato: ${endDate}
Kontrakt-ID: ${contractRef.id}\n`,
    ].join('');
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
    transaction.update(programRef, { contractId: contractRef.id, updatedAt: now });
    return { id: contractRef.id };
  });
  res.json(result);
});

export const signContract = createAuthEndpoint(async (req, res, user) => {
  assertDraftOnly();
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
  if (body.accepted !== true) {
    throw new HttpsError('failed-precondition', 'Kontrakten skal accepteres aktivt');
  }
  if (typeof body.fullName !== 'string' || body.fullName.trim().length < 2) {
    throw new HttpsError('invalid-argument', 'Underskriverens fulde navn er påkrævet');
  }
  const fullName = body.fullName.trim();
  const authUser = await getAuth().getUser(user.uid);
  if (!authUser.emailVerified || !authUser.email) {
    throw new HttpsError('failed-precondition', 'Din e-mailadresse skal være bekræftet');
  }
  const profile = await getUser(user.uid);

  const contractRef = contractsCollection.doc(contractId);
  const signatureRef = signaturesCollection.doc(contractId);
  const now = new Date().toISOString();
  await firestore.runTransaction(async (transaction) => {
    const [contractSnapshot, signatureSnapshot] = await Promise.all([
      transaction.get(contractRef),
      transaction.get(signatureRef),
    ]);
    if (!contractSnapshot.exists) {
      throw new HttpsError('not-found', 'Kontrakten blev ikke fundet');
    }
    if (signatureSnapshot.exists) {
      return;
    }
    const contract = contractSnapshot.data() as FirebaseFirestore.DocumentData;
    if (contract.customerId !== user.uid) {
      throw new HttpsError('permission-denied', 'Kontrakten tilhører ikke denne bruger');
    }
    if (contract.status === 'signed') {
      return;
    }
    const expectedName = `${profile.firstName ?? ''} ${profile.lastName ?? ''}`.trim();
    if (fullName.localeCompare(expectedName, 'da') !== 0) {
      throw new HttpsError('invalid-argument', 'Det fulde navn skal matche kundens profil');
    }
    const documentText = String(contract.acceptedDocumentText ?? '');
    const documentSha = sha256(documentText);
    transaction.update(contractRef, {
      status: 'signed',
      signedAt: now,
      updatedAt: now,
      sha256: documentSha,
      signerId: user.uid,
    });
    transaction.create(signatureRef, {
      contractId,
      customerId: user.uid,
      signerUid: user.uid,
      signerRole: 'customer',
      fullName,
      verifiedEmail: authUser.email,
      authenticationMethod: 'firebase-email-password',
      signedAt: now,
      documentSha256: documentSha,
      status: 'signed',
      idempotencyKey: typeof body.idempotencyKey === 'string'
        ? body.idempotencyKey
        : null,
      history: [{
        type: 'signed',
        at: now,
        uid: user.uid,
      }],
    });
  });

  const contractSnapshot = await contractRef.get();
  const contract = contractSnapshot.data() as FirebaseFirestore.DocumentData;
  const pdfBuffer = await generateContractPdf(contractId, contract, fullName, authUser.email);
  const pdfSha = sha256Buffer(pdfBuffer);
  const storagePath = `contracts/${user.uid}/${contractId}/contract-v${CONTRACT_TEMPLATE.version}.pdf`;
  await getStorage().bucket().file(storagePath).save(pdfBuffer, {
    contentType: 'application/pdf',
    metadata: {
      contentDisposition: `attachment; filename="TBFitness-kontrakt-${contractId}.pdf"`,
      metadata: {
        contractId,
        contractVersion: CONTRACT_TEMPLATE.version,
      },
    },
  });
  await contractRef.update({
    pdfStoragePath: storagePath,
    pdfSha256: pdfSha,
    updatedAt: new Date().toISOString(),
  });
  res.json({
    id: contractId,
    status: 'signed',
    pdfSha256: pdfSha,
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
  await firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(consentRef);
    if (!snapshot.exists) {
      throw new HttpsError('not-found', 'Samtykket blev ikke fundet');
    }
    if (snapshot.data()?.customerId !== user.uid) {
      throw new HttpsError('permission-denied', 'Samtykket tilhører ikke denne bruger');
    }
    transaction.update(consentRef, {
      status: 'revoked',
      revokedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  });
  res.json({ id: consentId, status: 'revoked' });
});

export const getMyConsents = createAuthEndpoint(async (req, res, user) => {
  const snapshot = await firestore.collection('consents')
    .where('customerId', '==', user.uid)
    .get();
  res.json(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
});

export const createGuardianInvitation = createAuthEndpoint(async (req, res, user) => {
  assertDraftOnly();
  const profile = await getUser(user.uid);
  const birthDate = profile.dateOfBirth
    ? new Date(`${profile.dateOfBirth}T00:00:00Z`)
    : null;
  if (!birthDate || Number.isNaN(birthDate.getTime())) {
    throw new HttpsError('failed-precondition', 'Kundens fødselsdato er påkrævet');
  }
  const today = new Date();
  let age = today.getUTCFullYear() - birthDate.getUTCFullYear();
  if (
    today.getUTCMonth() < birthDate.getUTCMonth()
    || (today.getUTCMonth() === birthDate.getUTCMonth() && today.getUTCDate() < birthDate.getUTCDate())
  ) {
    age--;
  }
  if (age >= 18) {
    throw new HttpsError('failed-precondition', 'Værgeinvitation kræver en kunde under 18 år');
  }
  const body = req.body as {
    contractId?: unknown;
    guardianName?: unknown;
    guardianEmail?: unknown;
    guardianPhone?: unknown;
    relation?: unknown;
    hasAuthority?: unknown;
    payer?: unknown;
  };
  const guardianEmail = typeof body.guardianEmail === 'string'
    ? body.guardianEmail.trim().toLowerCase()
    : '';
  if (
    typeof body.contractId !== 'string'
    || typeof body.guardianName !== 'string'
    || !guardianEmail
    || typeof body.guardianPhone !== 'string'
    || typeof body.relation !== 'string'
    || body.hasAuthority !== true
    || typeof body.payer !== 'string'
  ) {
    throw new HttpsError('invalid-argument', 'Værgens oplysninger er ufuldstændige');
  }
  const contractRef = contractsCollection.doc(body.contractId);
  const contractSnapshot = await contractRef.get();
  if (!contractSnapshot.exists || contractSnapshot.data()?.customerId !== user.uid) {
    throw new HttpsError('not-found', 'Kontrakten blev ikke fundet');
  }
  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const invitationRef = invitationsCollection.doc();
  await invitationRef.create({
    contractId: body.contractId,
    customerId: user.uid,
    guardianName: body.guardianName.trim(),
    guardianEmail,
    guardianPhone: body.guardianPhone.trim(),
    relation: body.relation.trim(),
    hasAuthority: true,
    payer: body.payer.trim(),
    role: 'guardian',
    tokenHash: hashToken(token),
    expiresAt,
    status: 'pending',
    createdAt: new Date().toISOString(),
  });
  const guardianUrl = `https://tbfitness.dk/booking/guardian/${encodeURIComponent(token)}`;
  await sendMail(
    guardianEmail,
    'Sikker underskrift af forløbsaftale',
    `<p>Hej ${body.guardianName.trim()}</p>
      <p>Du er inviteret til at gennemlæse og underskrive en forløbsaftale for en kunde under 18 år.</p>
      <p><a href="${guardianUrl}">Gå til sikker underskrift</a></p>
      <p>Linket udløber den ${expiresAt}.</p>`,
  );
  await contractRef.update({
    status: 'awaiting_guardian',
    updatedAt: new Date().toISOString(),
  });
  res.json({
    id: invitationRef.id,
    status: 'pending',
    expiresAt,
  });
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
  if (
    data.status !== 'pending'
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
  if (!contractSnapshot.exists) {
    throw new HttpsError('not-found', 'Kontrakten blev ikke fundet');
  }
  res.json({
    invitationId: invitation.id,
    contractId: data.contractId,
    guardianName: data.guardianName,
    guardianEmail: data.guardianEmail,
    contractText: contractSnapshot.data()?.acceptedDocumentText ?? '',
  });
});

export const signGuardianContract = createAuthEndpoint(async (req, res, user) => {
  assertDraftOnly();
  const body = req.body as {
    invitationId?: unknown;
    token?: unknown;
    fullName?: unknown;
  };
  const invitationId = typeof body.invitationId === 'string' ? body.invitationId.trim() : '';
  const token = typeof body.token === 'string' ? body.token.trim() : '';
  const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
  if (!invitationId || !token || fullName.length < 2) {
    throw new HttpsError('invalid-argument', 'Underskriftens oplysninger er ufuldstændige');
  }
  const authUser = await getAuth().getUser(user.uid);
  if (!authUser.emailVerified || !authUser.email) {
    throw new HttpsError('failed-precondition', 'Værgens e-mail skal være bekræftet');
  }
  const invitationRef = invitationsCollection.doc(invitationId);
  await firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(invitationRef);
    if (!snapshot.exists) {
      throw new HttpsError('not-found', 'Invitationslinket blev ikke fundet');
    }
    const invitation = snapshot.data();
    if (
      invitation?.status !== 'pending'
      || invitation.tokenHash !== hashToken(token)
      || typeof invitation.expiresAt !== 'string'
      || new Date(invitation.expiresAt).getTime() <= Date.now()
    ) {
      throw new HttpsError('failed-precondition', 'Invitationslinket er udløbet eller ugyldigt');
    }
    if (authUser.email.toLowerCase() !== String(invitation.guardianEmail).toLowerCase()) {
      throw new HttpsError('permission-denied', 'Underskriveren skal bruge værgens e-mailkonto');
    }
    if (fullName.localeCompare(String(invitation.guardianName), 'da') !== 0) {
      throw new HttpsError('invalid-argument', 'Værgens navn skal matche invitationen');
    }
    const contractRef = contractsCollection.doc(String(invitation.contractId));
    const contractSnapshot = await transaction.get(contractRef);
    if (!contractSnapshot.exists) {
      throw new HttpsError('not-found', 'Kontrakten blev ikke fundet');
    }
    const now = new Date().toISOString();
    transaction.update(invitationRef, {
      status: 'signed',
      guardianUid: user.uid,
      signedAt: now,
      signedName: fullName,
      updatedAt: now,
    });
    transaction.update(contractRef, {
      status: 'signed',
      guardianSignedAt: now,
      guardianUid: user.uid,
      updatedAt: now,
    });
    transaction.create(signaturesCollection.doc(`${String(invitation.contractId)}-guardian`), {
      contractId: invitation.contractId,
      customerId: invitation.customerId,
      signerUid: user.uid,
      signerRole: 'guardian',
      fullName,
      verifiedEmail: authUser.email,
      authenticationMethod: 'firebase-email-password',
      signedAt: now,
      documentSha256: sha256(String(contractSnapshot.data()?.acceptedDocumentText ?? '')),
      status: 'signed',
    });
  });
  res.json({ status: 'signed' });
});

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
  if (typeof contract?.pdfStoragePath !== 'string') {
    throw new HttpsError('failed-precondition', 'PDF-filen er endnu ikke genereret');
  }
  const file = getStorage().bucket().file(contract.pdfStoragePath);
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
): Promise<Buffer> => {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage();
  const { width, height } = page.getSize();
  const margin = 48;
  let y = height - margin;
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
        page.drawText(wrappedLine, { x: margin, y, size, font: selectedFont, color: rgb(0.1, 0.1, 0.1) });
        y -= size * 1.45;
      }
    }
  };
  addText('TBFitness', 20, true);
  addText('Forløbsaftale og samtykkeerklæring', 16, true);
  addText(`Kontrakt-ID: ${contractId}`);
  addText(`Kontraktversion: ${CONTRACT_TEMPLATE.version}`);
  addText(`Status: underskrevet - v${CONTRACT_TEMPLATE.version}`);
  addText(`Underskriver: ${signerName}`);
  addText(`Bekræftet e-mail: ${signerEmail}`);
  addText(`Underskrevet: ${contract.signedAt ?? new Date().toISOString()}`);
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
