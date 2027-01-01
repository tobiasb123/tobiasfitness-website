import { Booking, BookingBase, TimePeriod } from '@models/booking/interfaces';
import { DocumentData, getFirestore, Transaction } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { periodsOverlap } from '../../../../../models/booking/booking-availability';
import moment = require('moment');

const firestore = getFirestore();
const bookings = firestore.collection('bookings');
// All schedule writers touch the destination date to serialize competing reservations.
const locks = firestore.collection('booking-schedule-locks');
const reservations = firestore.collection('bookingReservations');

export async function runScheduleTransaction<T>(
  update: (transaction: Transaction) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    let callbackError: unknown;
    try {
      return await firestore.runTransaction(async (transaction) => {
        try {
          return await update(transaction);
        } catch (error) {
          callbackError = error;
          throw error;
        }
      });
    } catch (error) {
      // Only retry errors raised before the callback returns, never an ambiguous commit failure.
      const isClosedEmulatorTransaction = error === callbackError &&
        typeof error === 'object' && error !== null &&
        'code' in error && error.code === 3 &&
        'message' in error && error.message === '3 INVALID_ARGUMENT: Transaction is invalid or closed.' &&
        process.env.FUNCTIONS_EMULATOR === 'true' &&
        process.env.GCLOUD_PROJECT?.startsWith('demo-') === true &&
        /^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST ?? '');
      if (!isClosedEmulatorTransaction || attempt >= 3) {
        throw error;
      }
      console.warn('Lukket Firestore-emulatortransaktion genforsøges', { attempt });
    }
  }
}

export function validBookingSlot(date: string, period: TimePeriod): boolean {
  const validTime = (time: TimePeriod['start']) =>
    typeof time?.hour === 'string' &&
    /^\d{1,2}$/.test(time.hour) &&
    typeof time?.minute === 'string' &&
    /^\d{1,2}$/.test(time.minute) &&
    Number(time.hour) < 24 &&
    Number(time.minute) < 60;
  return (
    typeof date === 'string' &&
    moment(date, 'YYYY-MM-DD', true).isValid() &&
    !!period &&
    validTime(period.start) &&
    validTime(period.end) &&
    Number(period.start.hour) * 60 + Number(period.start.minute) <
      Number(period.end.hour) * 60 + Number(period.end.minute)
  );
}

function reservationPeriod(data: DocumentData): TimePeriod {
  const parse = (value: unknown) => {
    if (typeof value !== 'string' || !/^\d{1,2}:\d{1,2}$/.test(value)) {
      throw new HttpsError('internal', 'Reservationens tidsrum er ugyldigt');
    }
    const [hour, minute] = value.split(':');
    return { hour, minute };
  };
  const period = { start: parse(data.startTime), end: parse(data.endTime) };
  if (typeof data.date !== 'string' || !validBookingSlot(data.date, period)) {
    throw new HttpsError('internal', 'Reservationens tidsrum er ugyldigt');
  }
  return period;
}

export function reservationOverlaps(
  data: DocumentData,
  period: TimePeriod,
  now: moment.Moment,
): boolean {
  if (typeof data.expiresAt !== 'string') {
    throw new HttpsError('internal', 'Reservationens udløbstid er ugyldig');
  }
  const expiresAt = moment(data.expiresAt, moment.ISO_8601, true);
  if (!expiresAt.isValid()) {
    throw new HttpsError('internal', 'Reservationens udløbstid er ugyldig');
  }
  return expiresAt.isAfter(now) && periodsOverlap(reservationPeriod(data), period);
}

export function samePeriod(first: TimePeriod, second: TimePeriod): boolean {
  return Number(first.start.hour) === Number(second.start.hour) &&
    Number(first.start.minute) === Number(second.start.minute) &&
    Number(first.end.hour) === Number(second.end.hour) &&
    Number(first.end.minute) === Number(second.end.minute);
}

export async function createScheduledBooking(
  data: BookingBase,
  reservation?: { id: string; customerId: string },
  writeRelated?: (transaction: Transaction, bookingId: string) => void,
) {
  const ref = bookings.doc();
  await runScheduleTransaction(async (transaction) => {
    const lock = locks.doc(data.date);
    await transaction.get(lock);
    const existing = await transaction.get(bookings.where('date', '==', data.date));
    const activeReservations = await transaction.get(
      reservations.where('date', '==', data.date).where('status', '==', 'active'),
    );
    const reservationSnapshot = reservation
      ? await transaction.get(reservations.doc(reservation.id))
      : null;
    const now = moment();
    if (reservation) {
      const reserved = reservationSnapshot?.data();
      if (!reserved || reserved.customerId !== reservation.customerId ||
          reserved.status !== 'active' || reserved.date !== data.date ||
          !reservationOverlaps(reserved, data.timePeriod, now) ||
          !samePeriod(reservationPeriod(reserved), data.timePeriod)) {
        throw new HttpsError('failed-precondition', 'Reservationen er udløbet eller ugyldig');
      }
    }
    if (
      existing.docs.some((doc) => {
        const booking = doc.data() as Booking;
        return (
          booking.status !== 'cancelled' &&
          booking.status !== 'expired' &&
          periodsOverlap(data.timePeriod, booking.timePeriod)
        );
      }) ||
      activeReservations.docs.some((doc) =>
        doc.id !== reservation?.id && reservationOverlaps(doc.data(), data.timePeriod, now))
    ) {
      throw new HttpsError('already-exists', 'Dette tidsrum er ikke tilgængeligt');
    }
    transaction.set(lock, { updatedAt: new Date() });
    writeRelated?.(transaction, ref.id);
    transaction.create(ref, data);
    if (reservation) {
      transaction.update(reservations.doc(reservation.id), {
        status: 'consumed',
        bookingId: ref.id,
        updatedAt: now.toISOString(),
      });
    }
  });
  return ref;
}

export async function updateScheduledBooking(
  data: Booking,
  expected?: Pick<Booking, 'date' | 'timePeriod'>,
): Promise<Booking> {
  if (!data.id || data.id.includes('/') || !validBookingSlot(data.date, data.timePeriod)) {
    throw new HttpsError('invalid-argument', 'Dato eller tidsrum er ugyldigt');
  }
  const ref = bookings.doc(data.id);
  return runScheduleTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) throw new HttpsError('not-found', 'Booking findes ikke');
    const current = { ...snapshot.data(), id: snapshot.id } as Booking;
    const samePeriod = (a: TimePeriod, b: TimePeriod) =>
      a.start.hour === b.start.hour &&
      a.start.minute === b.start.minute &&
      a.end.hour === b.end.hour &&
      a.end.minute === b.end.minute;
    if (
      expected &&
      (current.date !== expected.date || !samePeriod(current.timePeriod, expected.timePeriod))
    ) {
      throw new HttpsError('aborted', 'Bookingen er ændret. Opdater siden og prøv igen.');
    }
    if (current.date !== data.date || !samePeriod(current.timePeriod, data.timePeriod)) {
      const lock = locks.doc(data.date);
      await transaction.get(lock);
      const existing = await transaction.get(bookings.where('date', '==', data.date));
      const activeReservations = await transaction.get(
        reservations.where('date', '==', data.date).where('status', '==', 'active'),
      );
      if (
        existing.docs.some(
          (doc) =>
            doc.id !== data.id &&
            periodsOverlap(data.timePeriod, (doc.data() as Booking).timePeriod),
        ) ||
        activeReservations.docs.some((doc) => reservationOverlaps(doc.data(), data.timePeriod, moment()))
      ) {
        throw new HttpsError('already-exists', 'Tidsrummet overlapper en anden booking');
      }
      transaction.set(lock, { updatedAt: new Date() });
    }
    transaction.update(
      ref,
      expected
        ? { date: data.date, timePeriod: data.timePeriod }
        : {
            uid: data.uid,
            firstName: data.firstName,
            lastName: data.lastName,
            email: data.email,
            phoneNumber: data.phoneNumber,
            service: data.service,
            serviceDescription: data.serviceDescription ?? current.serviceDescription,
            date: data.date,
            timePeriod: data.timePeriod,
          },
    );
    return current;
  });
}
