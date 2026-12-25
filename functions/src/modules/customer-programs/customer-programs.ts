import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import {
  CustomerPendingProgramSummary, CustomerProgramPriceSnapshot, PendingCustomerProgram,
} from '../../../../models/booking/customer-program';
import { isSpecialMeetingService } from '../../../../models/booking/booking-service';
import { isValidProgramSelection } from '../../../../models/booking/program-price';
import { createAdminEndpoint, createAuthEndpoint } from '../../shared/http';

const firestore = getFirestore();
const programs = firestore.collection('trainingPrograms');
const quotes = firestore.collection('programPriceQuotes');
const bookings = firestore.collection('bookings');
const services = firestore.collection('services');

const readId = (value: unknown): string =>
  typeof value === 'string' && value.trim() && !value.includes('/') ? value.trim() : '';

function linkedBookingStatus(
  booking: FirebaseFirestore.DocumentData | undefined,
  programId: string,
  customerId: string,
): NonNullable<PendingCustomerProgram['linkedBookingStatus']> {
  if (!booking || booking.uid !== customerId || booking.trainingProgramId !== programId) return 'unavailable';
  return booking.status === 'confirmed' || booking.status === 'cancelled' ? booking.status : 'other';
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
          };
        }
      }
      throw new HttpsError('failed-precondition', 'Priskladden er allerede knyttet til et forløb');
    }
    const price = priceSnapshot(quote);
    const selection = booking?.programSelection;
    const serviceId = readId(booking?.serviceId);
    if (!bookingDoc.exists || !booking || booking.uid !== customerId ||
        booking.status !== 'confirmed' || booking.trainingProgramId || !serviceId ||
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
    return { ...program, id: ref.id, linkedBookingStatus: 'confirmed' as const };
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
      };
      const contractId = readId(program.contractId);
      if (!contractId) return result;
      const contract = (await firestore.collection('contracts').doc(contractId).get()).data();
      if (contract?.status !== 'draft' || contract.trainingProgramId !== doc.id ||
          contract.customerId !== program.customerId || contract.bookingId !== program.firstBookingId ||
          typeof contract.startDate !== 'string' || typeof contract.endDate !== 'string') {
        return result;
      }
      return {
        ...result,
        contractDraft: { startDate: contract.startDate, endDate: contract.endDate },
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
      const firstBookingStatus = booking.status === 'confirmed' || booking.status === 'cancelled'
        ? booking.status : 'other';
      if (contractId) {
        const contract = (await firestore.collection('contracts').doc(contractId).get()).data();
        if (!contract || contract.status !== 'draft' || contract.customerId !== user.uid ||
            contract.trainingProgramId !== doc.id || contract.bookingId !== firstBookingId) {
          throw new HttpsError('failed-precondition', 'Et af dine forløbs kontraktkladder er ugyldig');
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
        ...(contractId ? { contractId } : {}),
      };
    }));
  res.json({ customerId: user.uid, programs: result });
});
