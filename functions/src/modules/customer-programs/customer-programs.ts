import { createHash, randomUUID } from 'crypto';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import {
  CustomerPendingProgramSummary, CustomerProgramPriceSnapshot, PendingCustomerProgram,
  TestContractStatus, TestHealthConsentAssessment, TestHealthConsentStatus, TestMinorHealthChoices,
} from '../../../../models/booking/customer-program';
import { isSpecialMeetingService } from '../../../../models/booking/booking-service';
import { calculateProgramPrice, isValidProgramSelection, programEndDate } from '../../../../models/booking/program-price';
import { createAdminEndpoint, createAuthEndpoint } from '../../shared/http';
import { isTestSigningEnabled } from '../contracts/test-signing';
import { CONTRACT_TEMPLATE } from '../contracts/contract-template';
import { programContractText } from '../contracts/program-draft';

const firestore = getFirestore();
const programs = firestore.collection('trainingPrograms');
const quotes = firestore.collection('programPriceQuotes');
const bookings = firestore.collection('bookings');
const services = firestore.collection('services');

const readId = (value: unknown): string =>
  typeof value === 'string' && value.trim() && !value.includes('/') ? value.trim() : '';

function documentRevision(snapshot: FirebaseFirestore.DocumentSnapshot): string | undefined {
  const updated = snapshot.updateTime;
  return updated ? `${updated.seconds}:${updated.nanoseconds}` : undefined;
}

async function testContractDetails(
  contract: FirebaseFirestore.DocumentData,
  contractId: string,
  customerId: string,
  includeRevision = false,
): Promise<{
  testContractStatus: TestContractStatus;
  testHealthConsentStatus?: TestHealthConsentStatus;
  testMinorHealthChoices?: TestMinorHealthChoices;
  testHealthConsentRevision?: string;
  testHealthConsentAssessment?: TestHealthConsentAssessment;
} | null> {
  if (!isTestSigningEnabled() || contract.testOnly !== true ||
      (contract.status !== 'test_signing' && contract.status !== 'test_signed' &&
       contract.status !== 'test_awaiting_guardian' && contract.status !== 'test_guardian_signed')) return null;
  const testContractStatus: TestContractStatus = contract.status;
  if (testContractStatus === 'test_guardian_signed') {
    const [customerSnapshot, guardianSnapshot, signatureSnapshot] = await Promise.all([
      firestore.collection('consents').doc(`${contractId}-test-minor-health-customer`).get(),
      firestore.collection('consents').doc(`${contractId}-test-minor-health-guardian`).get(),
      firestore.collection('contractSignatures').doc(`${contractId}-test-guardian`).get(),
    ]);
    const signature = signatureSnapshot.data();
    const guardianUid = signature?.testOnly === true && signature.status === 'test_signed' &&
      signature.signerRole === 'guardian' && signature.contractId === contractId &&
      signature.customerId === customerId && typeof signature.signerUid === 'string'
      ? signature.signerUid : undefined;
    const status = (snapshot: FirebaseFirestore.DocumentSnapshot, role: 'customer' | 'guardian') => {
      if (!guardianUid) return 'unavailable' as const;
      if (!snapshot.exists) return 'not_decided' as const;
      const consent = snapshot.data();
      return consent?.testOnly === true && consent.type === 'health' &&
        consent.contractId === contractId && consent.customerId === customerId &&
        consent.testMinorRole === role && consent.actorUid === (role === 'customer' ? customerId : guardianUid) &&
        (consent.status === 'test_granted' || consent.status === 'test_declined' || consent.status === 'test_revoked')
        ? consent.status as TestHealthConsentStatus : 'unavailable' as const;
    };
    return { testContractStatus, testMinorHealthChoices: {
      customer: status(customerSnapshot, 'customer'), guardian: status(guardianSnapshot, 'guardian'),
    } };
  }
  if (testContractStatus !== 'test_signed') return { testContractStatus };
  const snapshot = await firestore.collection('consents').doc(`${contractId}-test-health`).get();
  const consent = snapshot.data();
  const testHealthConsentStatus: TestHealthConsentStatus =
    consent?.customerId === customerId && consent.contractId === contractId &&
    consent.type === 'health' && consent.testOnly === true &&
    (consent.status === 'test_granted' || consent.status === 'test_declined' || consent.status === 'test_revoked')
      ? consent.status : 'unavailable';
  const assessment = consent?.testAssessment;
  const consentDecisionAt = testHealthConsentStatus === 'test_revoked' ? consent?.revokedAt : consent?.decidedAt;
  const validAssessment = (testHealthConsentStatus === 'test_declined' || testHealthConsentStatus === 'test_revoked') &&
    assessment?.consentStatus === testHealthConsentStatus &&
    typeof consentDecisionAt === 'string' && assessment.consentDecisionAt === consentDecisionAt &&
    (assessment.outcome === 'can_proceed' || assessment.outcome === 'cannot_proceed') &&
    typeof assessment.assessedAt === 'string' && typeof assessment.assessedBy === 'string';
  const revision = includeRevision && (testHealthConsentStatus === 'test_declined' ||
    testHealthConsentStatus === 'test_revoked') ? documentRevision(snapshot) : undefined;
  return {
    testContractStatus,
    testHealthConsentStatus,
    ...(revision ? { testHealthConsentRevision: revision } : {}),
    ...(validAssessment ? { testHealthConsentAssessment: {
      outcome: assessment.outcome, assessedAt: assessment.assessedAt,
    } } : {}),
  };
}

function linkedBookingStatus(
  booking: FirebaseFirestore.DocumentData | undefined,
  programId: string,
  customerId: string,
): NonNullable<PendingCustomerProgram['linkedBookingStatus']> {
  if (!booking || booking.uid !== customerId || booking.trainingProgramId !== programId) return 'unavailable';
  return booking.status === 'confirmed' || booking.status === 'cancelled' || booking.status === 'awaiting_guardian'
    ? booking.status : 'other';
}

function priceSnapshot(quote: Record<string, unknown>): CustomerProgramPriceSnapshot {
  const { months, sessions, basePriceOre, discountBasisPoints, discountOre,
    totalPriceOre, hourlyPriceOre, monthlyPaymentsOre } = quote;
  if (typeof months !== 'number' || typeof sessions !== 'number' ||
      typeof basePriceOre !== 'number' || typeof discountBasisPoints !== 'number' ||
      typeof discountOre !== 'number' || typeof totalPriceOre !== 'number' ||
      typeof hourlyPriceOre !== 'number' || !Array.isArray(monthlyPaymentsOre)) {
    throw new HttpsError('failed-precondition', 'Priskladden har ugyldige prisoplysninger');
  }
  const sessionsPerWeek = quote.sessionsPerWeek ?? sessions / (months * 4);
  const lengthDiscountOre = basePriceOre - totalPriceOre - discountOre;
  const lengthDiscountBasisPoints = quote.lengthDiscountBasisPoints;
  const amounts = [basePriceOre, discountOre, totalPriceOre, hourlyPriceOre];
  if (typeof sessionsPerWeek !== 'number' || !isValidProgramSelection(months, sessionsPerWeek) ||
      sessions !== months * 4 * sessionsPerWeek ||
      amounts.some((value) => !Number.isSafeInteger(value) || value < 0) ||
      !Number.isInteger(discountBasisPoints) || discountBasisPoints < 0 || discountBasisPoints > 10000 ||
      monthlyPaymentsOre.length !== months ||
      monthlyPaymentsOre.some((value: unknown) =>
        typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) ||
      monthlyPaymentsOre.reduce((sum: number, value: number) => sum + value, 0) !== totalPriceOre ||
      !Number.isSafeInteger(lengthDiscountOre) || lengthDiscountOre < 0 ||
      (quote.lengthDiscountOre !== undefined && quote.lengthDiscountOre !== lengthDiscountOre) ||
      (lengthDiscountBasisPoints !== undefined &&
        (typeof lengthDiscountBasisPoints !== 'number' || !Number.isInteger(lengthDiscountBasisPoints) ||
        lengthDiscountBasisPoints < 0 || lengthDiscountBasisPoints > 10000 ||
        Math.round(basePriceOre * lengthDiscountBasisPoints / 10000) !== lengthDiscountOre)) ||
      Math.round((totalPriceOre + discountOre) * discountBasisPoints / 10000) !== discountOre ||
      hourlyPriceOre !== Math.round(totalPriceOre / sessions)) {
    throw new HttpsError('failed-precondition', 'Priskladden har ugyldige prisoplysninger');
  }
  return {
    months, sessionsPerWeek, sessions, basePriceOre, discountBasisPoints, discountOre, lengthDiscountOre,
    totalPriceOre, hourlyPriceOre, monthlyPaymentsOre,
    ...(typeof lengthDiscountBasisPoints === 'number' ? { lengthDiscountBasisPoints } : {}),
  };
}

export const createPendingProgram = createAdminEndpoint(async (req, res, user) => {
  const body = req.body as { quoteId?: unknown; bookingId?: unknown };
  const quoteId = readId(body?.quoteId);
  const bookingId = readId(body?.bookingId);
  if (!quoteId || !bookingId) {
    throw new HttpsError('invalid-argument', 'Vælg en priskladde og en booking');
  }

  const ref = programs.doc();
  const result = await firestore.runTransaction(async (transaction) => {
    const quoteRef = quotes.doc(quoteId);
    const bookingRef = bookings.doc(bookingId);
    const quoteDoc = await transaction.get(quoteRef);
    const bookingDoc = await transaction.get(bookingRef);
    const quote = quoteDoc.data();
    const booking = bookingDoc.data();
    const customerId = readId(quote?.customerId);
    if (!quoteDoc.exists || !quote || quote.status !== 'draft' || !customerId) {
      throw new HttpsError('failed-precondition', 'Priskladden findes ikke eller er ugyldig');
    }
    if (quote.trainingProgramId) {
      const existingId = readId(quote.trainingProgramId);
      if (existingId) {
        const existing = await transaction.get(programs.doc(existingId));
        const program = existing.data();
        if (existing.exists && program?.kind === 'quote-draft-v1' &&
            program.status === 'pending' && program.priceStatus === 'proposed' &&
            program.customerId === customerId && program.firstBookingId === bookingId &&
            booking?.trainingProgramId === existingId) {
          return {
            ...program, id: existingId, linkedBookingStatus: linkedBookingStatus(booking, existingId, customerId),
            ...(isTestSigningEnabled() && booking?.testGuardianPending === true ? { testGuardianPending: true } : {}),
          };
        }
      }
      throw new HttpsError('failed-precondition', 'Priskladden er allerede knyttet til et forløb');
    }
    const price = priceSnapshot(quote);
    const selection = booking?.programSelection;
    const serviceId = readId(booking?.serviceId);
    const testGuardianBooking = isTestSigningEnabled() && booking?.status === 'awaiting_guardian' &&
      booking.testGuardianPending === true;
    if (!bookingDoc.exists || !booking || booking.uid !== customerId ||
        (booking.status !== 'confirmed' && !testGuardianBooking) || booking.trainingProgramId || !serviceId ||
        !selection || selection.months !== price.months ||
        selection.sessionsPerWeek !== price.sessionsPerWeek) {
      throw new HttpsError('failed-precondition', 'Booking og priskladde passer ikke sammen eller er allerede knyttet');
    }
    const serviceDoc = await transaction.get(services.doc(serviceId));
    const service = serviceDoc.data();
    const serviceName = typeof service?.title === 'string' ? service.title : '';
    if (!serviceDoc.exists || !service || service.active === false ||
        !serviceName || isSpecialMeetingService(serviceName) ||
        (booking.service !== serviceName && booking.service !== `${serviceName} - ${service.time}`)) {
      throw new HttpsError('failed-precondition', 'Bookingens ydelse er ikke tilgængelig');
    }
    const now = new Date().toISOString();
    const program = {
      customerId,
      serviceId,
      serviceName,
      firstBookingId: bookingId,
      quoteId,
      priceSnapshot: price,
      status: 'pending' as const,
      kind: 'quote-draft-v1' as const,
      priceStatus: 'proposed' as const,
      createdBy: user.uid,
      createdAt: now,
      updatedAt: now,
    };
    transaction.create(ref, program);
    transaction.update(quoteRef, { trainingProgramId: ref.id });
    transaction.update(bookingRef, { trainingProgramId: ref.id });
    return {
      ...program, id: ref.id, linkedBookingStatus: testGuardianBooking ? 'awaiting_guardian' as const : 'confirmed' as const,
      ...(testGuardianBooking ? { testGuardianPending: true } : {}),
    };
  });
  res.json(result);
});

export const getPendingPrograms = createAdminEndpoint(async (_req, res) => {
  const snapshot = await programs.where('status', '==', 'pending').get();
  const result = await Promise.all(snapshot.docs
    .filter((doc) => doc.data().kind === 'quote-draft-v1')
    .map(async (doc) => {
      const program = doc.data();
      const bookingId = readId(program.firstBookingId);
      const booking = bookingId ? (await bookings.doc(bookingId).get()).data() : undefined;
      const result = {
        ...program, id: doc.id, linkedBookingStatus: linkedBookingStatus(booking, doc.id, program.customerId),
        ...(typeof booking?.date === 'string' ? { firstBookingDate: booking.date } : {}),
        ...(isTestSigningEnabled() && booking?.testGuardianPending === true ? { testGuardianPending: true } : {}),
      };
      const contractId = readId(program.contractId);
      if (!contractId) return result;
      const contract = (await firestore.collection('contracts').doc(contractId).get()).data();
      if (!contract || contract.trainingProgramId !== doc.id ||
          contract.customerId !== program.customerId || contract.bookingId !== program.firstBookingId) {
        return result;
      }
      const contractPreview = typeof contract.acceptedDocumentText === 'string'
        ? { contractPreview: contract.acceptedDocumentText } : {};
      const testDetails = await testContractDetails(contract, contractId, program.customerId, true);
      if (testDetails) {
        const guardianDraft = (testDetails.testContractStatus === 'test_awaiting_guardian' ||
          testDetails.testContractStatus === 'test_guardian_signed') &&
          typeof contract.startDate === 'string' && typeof contract.endDate === 'string'
          ? { contractDraft: { startDate: contract.startDate, endDate: contract.endDate } } : {};
        return { ...result, ...testDetails, ...guardianDraft, ...contractPreview };
      }
      if (contract.status !== 'draft' ||
          typeof contract.startDate !== 'string' || typeof contract.endDate !== 'string') return result;
      return {
        ...result,
        contractDraft: { startDate: contract.startDate, endDate: contract.endDate },
        ...contractPreview,
      };
    }));
  res.json(result);
});

export const getMyPendingPrograms = createAuthEndpoint(async (_req, res, user) => {
  const snapshot = await programs.where('customerId', '==', user.uid).get();
  const result: CustomerPendingProgramSummary[] = await Promise.all(snapshot.docs
    .filter((doc) => {
      const program = doc.data();
      return program.kind === 'quote-draft-v1' && program.status === 'pending' &&
        program.priceStatus === 'proposed';
    })
    .map(async (doc) => {
      const program = doc.data();
      const price = program.priceSnapshot;
      const firstBookingId = readId(program.firstBookingId);
      const contractId = program.contractId === undefined ? undefined : readId(program.contractId);
      if (typeof program.serviceName !== 'string' || !program.serviceName.trim() || !firstBookingId ||
          !price || typeof price !== 'object' ||
          typeof price.months !== 'number' || typeof price.sessionsPerWeek !== 'number' ||
          !isValidProgramSelection(price.months, price.sessionsPerWeek) ||
          price.sessions !== price.months * 4 * price.sessionsPerWeek ||
          (program.contractId !== undefined && !contractId)) {
        throw new HttpsError('failed-precondition', 'Et af dine afventende forløb har ugyldige oplysninger');
      }
      const booking = (await bookings.doc(firstBookingId).get()).data();
      if (!booking || booking.uid !== user.uid || booking.trainingProgramId !== doc.id) {
        throw new HttpsError('failed-precondition', 'Et af dine forløbs bookinger er ugyldig');
      }
      const firstBookingStatus = booking.status === 'confirmed' || booking.status === 'cancelled' ||
        booking.status === 'awaiting_guardian'
        ? booking.status : 'other';
      let testDetails: Awaited<ReturnType<typeof testContractDetails>> = null;
      if (contractId) {
        const contract = (await firestore.collection('contracts').doc(contractId).get()).data();
        if (!contract || contract.customerId !== user.uid ||
            contract.trainingProgramId !== doc.id || contract.bookingId !== firstBookingId) {
          throw new HttpsError('failed-precondition', 'Et af dine forløbs kontraktkladder er ugyldig');
        }
        testDetails = await testContractDetails(contract, contractId, user.uid);
        if (contract.status !== 'draft' && !testDetails) {
          throw new HttpsError('failed-precondition', 'Et af dine forløbs kontrakter er ugyldig');
        }
      }
      return {
        id: doc.id,
        serviceName: program.serviceName,
        months: price.months,
        sessionsPerWeek: price.sessionsPerWeek,
        sessions: price.sessions,
        firstBookingId,
        firstBookingStatus,
        ...(program.bookingReviewRequired === true ? {
          bookingReviewRequired: true,
          ...(program.bookingReview?.reason === 'first_booking_cancelled' ||
            program.bookingReview?.reason === 'first_booking_rescheduled' ||
            program.bookingReview?.reason === 'first_booking_replaced'
            ? { bookingReviewReason: program.bookingReview.reason } : {}),
        } : {}),
        ...(contractId ? { contractId } : {}),
        ...(contractId ? { contractApproved: program.approvedContractId === contractId } : {}),
        ...(testDetails ?? {}),
      };
    }));
  res.json({ customerId: user.uid, programs: result });
});

export const reviseProgramDraft = createAdminEndpoint(async (req, res, user) => {
  const body = req.body as {
    trainingProgramId?: unknown; contractId?: unknown; startDate?: unknown;
    months?: unknown; sessionsPerWeek?: unknown; discountBasisPoints?: unknown;
  };
  const programId = readId(body?.trainingProgramId);
  const expectedContractId = readId(body?.contractId);
  const startDate = typeof body?.startDate === 'string' ? body.startDate : '';
  const { months, sessionsPerWeek, discountBasisPoints } = body ?? {};
  if (!programId || !expectedContractId || typeof months !== 'number' ||
      typeof sessionsPerWeek !== 'number' || !isValidProgramSelection(months, sessionsPerWeek) ||
      typeof discountBasisPoints !== 'number' || !Number.isInteger(discountBasisPoints) ||
      discountBasisPoints < 0 || discountBasisPoints > 10000) {
    throw new HttpsError('invalid-argument', 'Vælg gyldige forløbsoplysninger og rabat');
  }
  const endDate = programEndDate(startDate, months);
  if (!endDate) throw new HttpsError('invalid-argument', 'Startdatoen er ugyldig');
  const price = calculateProgramPrice(months, sessionsPerWeek, discountBasisPoints);
  const programRef = programs.doc(programId);
  const newContractRef = firestore.collection('contracts').doc();
  const newQuoteRef = quotes.doc();
  await firestore.runTransaction(async (transaction) => {
    const program = (await transaction.get(programRef)).data();
    if (!program || program.kind !== 'quote-draft-v1' || program.status !== 'pending' ||
        program.priceStatus !== 'proposed' || program.contractId !== expectedContractId ||
        program.bookingReviewRequired === true) {
      throw new HttpsError('failed-precondition', 'Forløbet er ændret eller kræver gennemgang');
    }
    const oldContractRef = firestore.collection('contracts').doc(expectedContractId);
    const bookingRef = bookings.doc(program.firstBookingId);
    const [contractSnapshot, bookingSnapshot, profileSnapshot] = await Promise.all([
      transaction.get(oldContractRef), transaction.get(bookingRef),
      transaction.get(firestore.collection('users').doc(program.customerId)),
    ]);
    const contract = contractSnapshot.data();
    const booking = bookingSnapshot.data();
    const profile = profileSnapshot.data();
    const pendingGuardianInvitation = isTestSigningEnabled() && contract?.status === 'test_awaiting_guardian' &&
      contract.testOnly === true && booking?.status === 'awaiting_guardian' &&
      booking.testGuardianContractId === expectedContractId;
    const testGuardianBooking = isTestSigningEnabled() && booking?.status === 'awaiting_guardian' &&
      (pendingGuardianInvitation || (booking.testGuardianPending === true &&
        (!booking.testGuardianContractId ||
         (contract?.status === 'draft' && booking.testGuardianContractId === expectedContractId))));
    if (!contract || (contract.status !== 'draft' && !pendingGuardianInvitation) ||
        contract.customerId !== program.customerId || contract.trainingProgramId !== programId ||
        contract.bookingId !== program.firstBookingId || contract.templateId !== CONTRACT_TEMPLATE.id ||
        contract.templateVersion !== CONTRACT_TEMPLATE.version ||
        typeof contract.acceptedDocumentText !== 'string' ||
        createHash('sha256').update(contract.acceptedDocumentText, 'utf8').digest('hex') !== contract.sha256 ||
        !booking || booking.uid !== program.customerId || booking.trainingProgramId !== programId ||
        (booking.status !== 'confirmed' && !testGuardianBooking) ||
        typeof booking.date !== 'string' || booking.date < startDate || booking.date > endDate || !profile) {
      throw new HttpsError('failed-precondition', 'Kontrakten eller første booking kan ikke ændres');
    }
    let invitationRef: FirebaseFirestore.DocumentReference | undefined;
    if (pendingGuardianInvitation) {
      const invitationId = readId(contract.testGuardianInvitationId);
      if (!invitationId) throw new HttpsError('failed-precondition', 'Værgeinvitationen er ugyldig');
      invitationRef = firestore.collection('contractInvitations').doc(invitationId);
      const invitation = (await transaction.get(invitationRef)).data();
      if (!invitation || invitation.contractId !== expectedContractId || invitation.status !== 'test_pending') {
        throw new HttpsError('failed-precondition', 'Værgeinvitationen er ændret');
      }
    }
    const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
    const fullName = `${text(profile.firstName)} ${text(profile.lastName)}`.trim();
    if (!fullName) throw new HttpsError('failed-precondition', 'Kundens navn mangler');
    const acceptedDocumentText = programContractText({
      fullName, dateOfBirth: text(profile.dateOfBirth), email: text(profile.email),
      phoneNumber: text(profile.phoneNumber), serviceName: program.serviceName, price,
      startDate, endDate, contractId: newContractRef.id,
    });
    const now = new Date().toISOString();
    transaction.create(newQuoteRef, {
      ...price, customerId: program.customerId, status: 'draft', trainingProgramId: programId,
      createdBy: user.uid, createdAt: now, replacesQuoteId: program.quoteId,
    });
    transaction.create(newContractRef, {
      customerId: program.customerId, bookingId: program.firstBookingId, trainingProgramId: programId,
      templateId: CONTRACT_TEMPLATE.id, templateVersion: CONTRACT_TEMPLATE.version, status: 'draft',
      startDate, endDate, acceptedDocumentText,
      sha256: createHash('sha256').update(acceptedDocumentText, 'utf8').digest('hex'),
      replacesContractId: expectedContractId, createdBy: user.uid, createdAt: now, updatedAt: now,
    });
    transaction.update(oldContractRef, {
      status: 'superseded', supersededByContractId: newContractRef.id, updatedAt: now,
    });
    if (invitationRef) {
      transaction.update(invitationRef, { status: 'superseded', updatedAt: now });
    }
    if (testGuardianBooking) {
      transaction.update(bookingRef, {
        testGuardianContractId: FieldValue.delete(), testGuardianPending: true,
        contractId: newContractRef.id, updatedAt: now,
      });
    } else {
      transaction.update(bookingRef, { contractId: newContractRef.id, updatedAt: now });
    }
    transaction.update(programRef, {
      quoteId: newQuoteRef.id, contractId: newContractRef.id, priceSnapshot: price,
      approvedContractId: FieldValue.delete(), approvedAt: FieldValue.delete(),
      approvedBy: FieldValue.delete(), updatedAt: now,
    });
  });
  res.json({ id: programId, contractId: newContractRef.id });
});

export const approveProgramDraft = createAdminEndpoint(async (req, res, user) => {
  const body = req.body as { trainingProgramId?: unknown; contractId?: unknown };
  const programId = readId(body?.trainingProgramId);
  const contractId = readId(body?.contractId);
  if (!programId || !contractId) throw new HttpsError('invalid-argument', 'Vælg forløb og kontrakt');
  await firestore.runTransaction(async (transaction) => {
    const programRef = programs.doc(programId);
    const program = (await transaction.get(programRef)).data();
    if (!program || program.kind !== 'quote-draft-v1' || program.status !== 'pending' ||
        program.priceStatus !== 'proposed' || program.contractId !== contractId ||
        program.bookingReviewRequired === true) {
      throw new HttpsError('failed-precondition', 'Forløbet er ændret eller kræver gennemgang');
    }
    const [contractSnapshot, bookingSnapshot] = await Promise.all([
      transaction.get(firestore.collection('contracts').doc(contractId)),
      transaction.get(bookings.doc(program.firstBookingId)),
    ]);
    const contract = contractSnapshot.data();
    const booking = bookingSnapshot.data();
    const guardianPending = isTestSigningEnabled() && booking?.status === 'awaiting_guardian' &&
      booking.testGuardianPending === true &&
      (!booking.testGuardianContractId || booking.testGuardianContractId === contractId);
    if (!contract || contract.status !== 'draft' || contract.trainingProgramId !== programId ||
        contract.customerId !== program.customerId || contract.bookingId !== program.firstBookingId ||
        contract.templateId !== CONTRACT_TEMPLATE.id || contract.templateVersion !== CONTRACT_TEMPLATE.version ||
        !booking || booking.uid !== program.customerId || booking.trainingProgramId !== programId ||
        (booking.status !== 'confirmed' && !guardianPending) ||
        typeof booking.date !== 'string' || typeof contract.startDate !== 'string' ||
        typeof contract.endDate !== 'string' || booking.date < contract.startDate || booking.date > contract.endDate ||
        typeof contract.acceptedDocumentText !== 'string' ||
        createHash('sha256').update(contract.acceptedDocumentText, 'utf8').digest('hex') !== contract.sha256) {
      throw new HttpsError('failed-precondition', 'Kontrakten eller første booking er ugyldig');
    }
    transaction.update(programRef, {
      approvedContractId: contractId, approvedBy: user.uid, approvedAt: new Date().toISOString(),
    });
  });
  res.json({ id: programId, approvedContractId: contractId });
});

export const assessTestHealthConsent = createAdminEndpoint(async (req, res, user) => {
  if (!isTestSigningEnabled()) {
    throw new HttpsError('failed-precondition', 'Testvurdering er kun tilgængelig i det lokale testmiljø');
  }
  const body = req.body as { trainingProgramId?: unknown; consentRevision?: unknown; outcome?: unknown };
  const programId = readId(body?.trainingProgramId);
  const revision = typeof body?.consentRevision === 'string' ? body.consentRevision : '';
  const outcome = body?.outcome;
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some((key) => !['trainingProgramId', 'consentRevision', 'outcome'].includes(key)) ||
      !programId || !/^\d+:\d+$/.test(revision) ||
      (outcome !== 'can_proceed' && outcome !== 'cannot_proceed')) {
    throw new HttpsError('invalid-argument', 'Vælg et forløb og et gyldigt testudfald');
  }
  const result = await firestore.runTransaction(async (transaction) => {
    const program = (await transaction.get(programs.doc(programId))).data();
    const contractId = readId(program?.contractId);
    if (!program || program.kind !== 'quote-draft-v1' || program.status !== 'pending' ||
        program.priceStatus !== 'proposed' || !readId(program.customerId) || !contractId) {
      throw new HttpsError('failed-precondition', 'Det afventende testforløb kunne ikke bekræftes');
    }
    const contractRef = firestore.collection('contracts').doc(contractId);
    const consentRef = firestore.collection('consents').doc(`${contractId}-test-health`);
    const [contractSnapshot, consentSnapshot] = await Promise.all([
      transaction.get(contractRef), transaction.get(consentRef),
    ]);
    const contract = contractSnapshot.data();
    const consent = consentSnapshot.data();
    if (!contract || contract.status !== 'test_signed' || contract.testOnly !== true ||
        contract.customerId !== program.customerId || contract.trainingProgramId !== programId ||
        contract.bookingId !== program.firstBookingId ||
        !consent || consent.customerId !== program.customerId || consent.contractId !== contractId ||
        consent.type !== 'health' || consent.testOnly !== true ||
        (consent.status !== 'test_declined' && consent.status !== 'test_revoked')) {
      throw new HttpsError('failed-precondition', 'Testaftalen eller helbredssamtykket er ikke gyldigt til vurdering');
    }
    if (documentRevision(consentSnapshot) !== revision) {
      throw new HttpsError('failed-precondition', 'Samtykket eller vurderingen er ændret. Opdatér forløbene og prøv igen.');
    }
    const consentDecisionAt = consent.status === 'test_revoked' ? consent.revokedAt : consent.decidedAt;
    if (typeof consentDecisionAt !== 'string' || !consentDecisionAt) {
      throw new HttpsError('failed-precondition', 'Tidspunktet for testsamtykket kunne ikke bekræftes');
    }
    const assessedAt = new Date().toISOString();
    const assessment = {
      id: randomUUID(), outcome, consentStatus: consent.status, consentDecisionAt, assessedAt, assessedBy: user.uid,
    };
    transaction.update(consentRef, {
      testAssessment: assessment,
      testAssessmentHistory: FieldValue.arrayUnion(assessment),
      updatedAt: assessedAt,
    });
    return { outcome, assessedAt };
  });
  res.json(result);
});

export const reviewPendingProgramBooking = createAdminEndpoint(async (req, res, user) => {
  const body = req.body as { trainingProgramId?: unknown; note?: unknown };
  const programId = readId(body?.trainingProgramId);
  const note = typeof body?.note === 'string' ? body.note.trim() : '';
  if (!programId || !note || note.length > 500) {
    throw new HttpsError('invalid-argument', 'Forløb og et notat på højst 500 tegn er påkrævet');
  }

  const programRef = programs.doc(programId);
  const result = await firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(programRef);
    const program = snapshot.data();
    const review = program?.bookingReview;
    if (!program || program.kind !== 'quote-draft-v1' || program.status !== 'pending' ||
        program.priceStatus !== 'proposed' || program.bookingReviewRequired !== true ||
        !['first_booking_cancelled', 'first_booking_rescheduled', 'first_booking_replaced']
          .includes(String(review?.reason)) ||
        review.bookingId !== program.firstBookingId) {
      throw new HttpsError('failed-precondition', 'Forløbet har ingen gyldig bookingændring at gennemgå');
    }

    const bookingSnapshot = await transaction.get(bookings.doc(program.firstBookingId));
    const booking = bookingSnapshot.data();
    if (!booking || booking.uid !== program.customerId || booking.trainingProgramId !== programId) {
      throw new HttpsError('failed-precondition', 'Den tilknyttede booking kunne ikke bekræftes');
    }

    const reviewedAt = new Date().toISOString();
    const bookingReview = { ...review, reviewedAt, reviewedBy: user.uid, reviewNote: note };
    transaction.update(programRef, {
      bookingReviewRequired: false,
      bookingReview,
      bookingReviewHistory: FieldValue.arrayUnion({
        status: 'reviewed', bookingId: program.firstBookingId, at: reviewedAt, by: user.uid, note,
      }),
      updatedAt: reviewedAt,
    });
    return { id: programId, bookingReviewRequired: false, bookingReview };
  });
  res.json(result);
});

export const replaceCancelledProgramBooking = createAdminEndpoint(async (req, res, user) => {
  const body = req.body as { trainingProgramId?: unknown; bookingId?: unknown };
  const programId = readId(body?.trainingProgramId);
  const replacementBookingId = readId(body?.bookingId);
  if (!programId || !replacementBookingId) {
    throw new HttpsError('invalid-argument', 'Vælg et afventende forløb og en bekræftet booking');
  }

  const programRef = programs.doc(programId);
  const replacementBookingRef = bookings.doc(replacementBookingId);
  const result = await firestore.runTransaction(async (transaction) => {
    const programSnapshot = await transaction.get(programRef);
    const program = programSnapshot.data();
    if (!program || program.kind !== 'quote-draft-v1' || program.status !== 'pending' ||
        program.priceStatus !== 'proposed' ||
        program.bookingReview?.reason !== 'first_booking_cancelled' ||
        program.bookingReview.bookingId !== program.firstBookingId ||
        typeof program.customerId !== 'string' || typeof program.firstBookingId !== 'string' ||
        typeof program.serviceId !== 'string' || !program.serviceId ||
        !program.priceSnapshot || !isValidProgramSelection(
          program.priceSnapshot.months, program.priceSnapshot.sessionsPerWeek,
        )) {
      throw new HttpsError('failed-precondition', 'Forløbet har ikke en aflyst første booking, der kan erstattes');
    }

    const oldBookingRef = bookings.doc(program.firstBookingId);
    const [oldBookingSnapshot, replacementBookingSnapshot] = await Promise.all([
      transaction.get(oldBookingRef),
      transaction.get(replacementBookingRef),
    ]);
    const oldBooking = oldBookingSnapshot.data();
    const replacementBooking = replacementBookingSnapshot.data();
    if (!oldBooking || oldBooking.uid !== program.customerId ||
        oldBooking.trainingProgramId !== programId || oldBooking.status !== 'cancelled') {
      throw new HttpsError('failed-precondition', 'Den nuværende første booking er ikke aflyst eller tilknyttet korrekt');
    }
    const testGuardianBooking = isTestSigningEnabled() && replacementBooking?.status === 'awaiting_guardian' &&
      replacementBooking.testGuardianPending === true && !replacementBooking.testGuardianContractId;
    if (!replacementBooking || replacementBookingId === program.firstBookingId ||
        replacementBooking.uid !== program.customerId ||
        (replacementBooking.status !== 'confirmed' && !testGuardianBooking) ||
        replacementBooking.trainingProgramId || replacementBooking.serviceId !== program.serviceId ||
        replacementBooking.programSelection?.months !== program.priceSnapshot.months ||
        replacementBooking.programSelection?.sessionsPerWeek !== program.priceSnapshot.sessionsPerWeek) {
      throw new HttpsError('failed-precondition', 'Den nye booking skal være bekræftet og passe til kunden og forløbet');
    }

    const serviceSnapshot = await transaction.get(services.doc(program.serviceId));
    const service = serviceSnapshot.data();
    const serviceName = typeof service?.title === 'string' ? service.title : '';
    if (!serviceSnapshot.exists || !service || service.active === false || !serviceName ||
        (replacementBooking.service !== serviceName &&
          replacementBooking.service !== `${serviceName} - ${service.time}`)) {
      throw new HttpsError('failed-precondition', 'Den nye booking bruger ikke forløbets aktive ydelse');
    }

    let contractRef: FirebaseFirestore.DocumentReference | undefined;
    let replacementContract: { ref: FirebaseFirestore.DocumentReference; data: FirebaseFirestore.DocumentData } | undefined;
    let invitationRef: FirebaseFirestore.DocumentReference | undefined;
    if (program.contractId !== undefined) {
      const contractId = readId(program.contractId);
      if (!contractId) throw new HttpsError('failed-precondition', 'Forløbets kontraktkladde er ugyldig');
      contractRef = firestore.collection('contracts').doc(contractId);
      const contract = (await transaction.get(contractRef)).data();
      const replaceableTestGuardian = isTestSigningEnabled() && contract?.testOnly === true &&
        (contract.status === 'test_awaiting_guardian' || contract.status === 'test_guardian_signed');
      if (!contract || (contract.status !== 'draft' && !replaceableTestGuardian) ||
          contract.customerId !== program.customerId ||
          contract.trainingProgramId !== programId || contract.bookingId !== program.firstBookingId) {
        throw new HttpsError('failed-precondition', 'Den eksisterende kontraktkladde kan ikke erstattes');
      }
      const suffix = `Startdato: ${contract.startDate}\nSlutdato: ${contract.endDate}\nKontrakt-ID: ${contractId}\n`;
      if (typeof contract.startDate !== 'string' || typeof contract.endDate !== 'string' ||
          typeof replacementBooking.date !== 'string' ||
          replacementBooking.date < contract.startDate || replacementBooking.date > contract.endDate ||
          contract.templateId !== CONTRACT_TEMPLATE.id || contract.templateVersion !== CONTRACT_TEMPLATE.version ||
          typeof contract.acceptedDocumentText !== 'string' || !contract.acceptedDocumentText.endsWith(suffix) ||
          createHash('sha256').update(contract.acceptedDocumentText, 'utf8').digest('hex') !== contract.sha256) {
        throw new HttpsError('failed-precondition', 'Kontrakten eller datoen for den nye booking er ugyldig');
      }
      if (contract.status === 'test_awaiting_guardian') {
        const invitationId = readId(contract.testGuardianInvitationId);
        if (!invitationId) throw new HttpsError('failed-precondition', 'Værgeinvitationen er ugyldig');
        invitationRef = firestore.collection('contractInvitations').doc(invitationId);
        const invitation = (await transaction.get(invitationRef)).data();
        if (!invitation || invitation.contractId !== contractId || invitation.status !== 'test_pending') {
          throw new HttpsError('failed-precondition', 'Værgeinvitationen er ændret');
        }
      }
      const ref = firestore.collection('contracts').doc();
      const text = contract.acceptedDocumentText.slice(0, -suffix.length) +
        `Startdato: ${contract.startDate}\nSlutdato: ${contract.endDate}\nKontrakt-ID: ${ref.id}\n`;
      replacementContract = {
        ref,
        data: {
          customerId: program.customerId, bookingId: replacementBookingId, trainingProgramId: programId,
          templateId: contract.templateId, templateVersion: contract.templateVersion, status: 'draft',
          startDate: contract.startDate, endDate: contract.endDate, acceptedDocumentText: text,
          sha256: createHash('sha256').update(text, 'utf8').digest('hex'), replacesContractId: contractId,
        },
      };
    }

    const now = new Date().toISOString();
    const bookingReview = {
      reason: 'first_booking_replaced' as const,
      bookingId: replacementBookingId,
      replacedBookingId: program.firstBookingId,
      replacementBookingId,
      at: now,
    };
    if (contractRef) {
      transaction.update(contractRef, {
        status: 'superseded',
        supersededReason: 'first_booking_replaced',
        ...(replacementContract ? { supersededByContractId: replacementContract.ref.id } : {}),
        updatedAt: now,
      });
    }
    if (invitationRef) transaction.update(invitationRef, { status: 'superseded', updatedAt: now });
    if (replacementContract) {
      transaction.create(replacementContract.ref, {
        ...replacementContract.data, createdBy: user.uid, createdAt: now, updatedAt: now,
      });
    }
    transaction.update(oldBookingRef, {
      programHistory: FieldValue.arrayUnion({ type: 'replaced_as_first_booking', trainingProgramId: programId, at: now }),
      updatedAt: now,
    });
    transaction.update(replacementBookingRef, {
      trainingProgramId: programId,
      ...(replacementContract ? { contractId: replacementContract.ref.id } : {}),
      updatedAt: now,
    });
    transaction.update(programRef, {
      firstBookingId: replacementBookingId,
      approvedContractId: FieldValue.delete(),
      approvedAt: FieldValue.delete(),
      approvedBy: FieldValue.delete(),
      ...(replacementContract ? { contractId: replacementContract.ref.id } : {}),
      bookingReviewRequired: true,
      bookingReview,
      bookingReviewHistory: FieldValue.arrayUnion({
        status: 'replacement_linked',
        replacedBookingId: program.firstBookingId,
        replacementBookingId,
        at: now,
        by: user.uid,
      }),
      updatedAt: now,
    });
    return {
      id: programId,
      firstBookingId: replacementBookingId,
      bookingReviewRequired: true,
      bookingReview,
      ...(contractRef ? { supersededContractId: contractRef.id } : {}),
      ...(replacementContract ? { contractId: replacementContract.ref.id } : {}),
    };
  });
  res.json(result);
});
