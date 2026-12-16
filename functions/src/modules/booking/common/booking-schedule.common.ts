import { Booking, BookingBase, TimePeriod } from '@models/booking/interfaces';
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { periodsOverlap } from '../../../../../models/booking/booking-availability';
import moment = require('moment');

const firestore = getFirestore();
const bookings = firestore.collection('bookings');
// All schedule writers touch the destination date to serialize competing reservations.
const locks = firestore.collection('booking-schedule-locks');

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

export async function createScheduledBooking(data: BookingBase) {
  const ref = bookings.doc();
  await firestore.runTransaction(async (transaction) => {
    const lock = locks.doc(data.date);
    await transaction.get(lock);
    const existing = await transaction.get(bookings.where('date', '==', data.date));
    if (
      existing.docs.some((doc) =>
        periodsOverlap(data.timePeriod, (doc.data() as Booking).timePeriod),
      )
    ) {
      throw new HttpsError('already-exists', 'Dette tidsrum er ikke tilgængeligt');
    }
    transaction.set(lock, { updatedAt: new Date() });
    transaction.create(ref, data);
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
  return firestore.runTransaction(async (transaction) => {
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
      if (
        existing.docs.some(
          (doc) =>
            doc.id !== data.id &&
            periodsOverlap(data.timePeriod, (doc.data() as Booking).timePeriod),
        )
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
