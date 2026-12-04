import { UserProfile } from '@models/auth/interfaces';
import {
  Booking,
  BookingAvailability,
  BookingBase,
  BookingDateBlock,
  TimePeriod,
} from '@models/booking/interfaces';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/https';
import { ADMIN_CALENDAR_BOOKING_DURATIONS } from '../../../../models/booking/booking-time-options';
import { getDateBlocks, setBookingAvailability } from '../../shared/config';
import { createAdminEndpoint } from '../../shared/http';
import { getAllUsers, getUser } from '../auth/common/auth.common';
import {
  createScheduledBooking,
  updateScheduledBooking,
  validBookingSlot,
} from '../booking/common/booking-schedule.common';
import { commonGetServices } from '../booking/common/booking.common';
import { calendarBookingMail } from '../booking/common/calendar-booking-mail.common';
import { sendMail } from '../mail/common/mail.common';
import moment = require('moment-timezone');

const firestore = getFirestore();
const bookingsCollection = firestore.collection('bookings');

export const getUsers = createAdminEndpoint(async (req, res, user) => {
  const users = await getAllUsers();
  res.json(users);
});

export const updateUserProfile = createAdminEndpoint(async (req, res) => {
  const data = req.body as Partial<UserProfile> | null;
  const address = data?.address;
  if (
    !data ||
    typeof data.uid !== 'string' ||
    !data.uid ||
    data.uid.includes('/') ||
    typeof data.firstName !== 'string' ||
    !data.firstName.trim() ||
    typeof data.lastName !== 'string' ||
    !data.lastName.trim() ||
    typeof data.email !== 'string' ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email.trim()) ||
    typeof data.age !== 'number' ||
    !Number.isInteger(data.age) ||
    data.age < 1 ||
    data.age > 120 ||
    typeof data.phoneNumber !== 'string' ||
    !data.phoneNumber.trim() ||
    !address ||
    typeof address.street !== 'string' ||
    !address.street.trim() ||
    typeof address.city !== 'string' ||
    !address.city.trim() ||
    typeof address.postalCode !== 'number' ||
    !Number.isInteger(address.postalCode) ||
    address.postalCode < 1 ||
    address.postalCode > 9999
  ) {
    throw new HttpsError('invalid-argument', 'Kontrollér brugerens oplysninger.');
  }

  const existing = await getUser(data.uid);
  const auth = getAuth();
  const account = await auth.getUser(data.uid);
  const email = data.email.trim();
  const changes = {
    firstName: data.firstName.trim(),
    lastName: data.lastName.trim(),
    age: data.age,
    email,
    phoneNumber: data.phoneNumber.trim(),
    address: {
      street: address.street.trim(),
      postalCode: address.postalCode,
      city: address.city.trim(),
    },
  };
  const emailChanged = email !== account.email;
  if (emailChanged && !account.email) {
    throw new HttpsError('failed-precondition', 'Brugerens login mangler en e-mailadresse.');
  }
  if (emailChanged) {
    await auth.updateUser(data.uid, { email });
  }
  try {
    await firestore.collection('users').doc(data.uid).update(changes);
  } catch (error) {
    if (emailChanged) {
      try {
        await auth.updateUser(data.uid, {
          email: account.email,
          emailVerified: account.emailVerified,
        });
      } catch (rollbackError) {
        console.error(
          'Kunne ikke gendanne login-e-mail efter fejl ved profilopdatering',
          rollbackError,
        );
        throw new HttpsError(
          'internal',
          'Profilen kunne ikke gemmes, og login-e-mailen skal kontrolleres manuelt.',
        );
      }
    }
    console.error('Kunne ikke gemme brugerprofil', error);
    throw new HttpsError('internal', 'Profilen kunne ikke gemmes. Prøv igen.');
  }
  res.json({ ...existing, ...changes, uid: data.uid });
});

const parseBookingAvailability = (
  value: unknown,
  existingDateBlocks: BookingAvailability['dateBlocks'],
): BookingAvailability => {
  if (typeof value !== 'object' || value === null) {
    throw new HttpsError('invalid-argument', 'Bookingstiderne er ugyldige');
  }

  const input = value as { blockedDays?: unknown; timePeriods?: unknown; dateBlocks?: unknown };
  const blockedDays = Array.isArray(input.blockedDays)
    ? input.blockedDays.filter(
        (day: unknown): day is number =>
          typeof day === 'number' && Number.isInteger(day) && day >= 0 && day <= 6,
      )
    : [];
  if (
    !Array.isArray(input.blockedDays) ||
    blockedDays.length !== input.blockedDays.length ||
    new Set(blockedDays).size !== blockedDays.length ||
    !Array.isArray(input.timePeriods)
  ) {
    throw new HttpsError('invalid-argument', 'Bookingstiderne er ugyldige');
  }

  const parsePeriod = (value: unknown): TimePeriod => {
    if (typeof value !== 'object' || value === null) {
      throw new HttpsError('invalid-argument', 'Et tidsrum er ugyldigt');
    }

    const period = value as {
      start?: { hour?: unknown; minute?: unknown };
      end?: { hour?: unknown; minute?: unknown };
    };
    const parseTime = (time: { hour?: unknown; minute?: unknown } | undefined) => {
      const hour =
        typeof time?.hour === 'string' && /^\d{1,2}$/.test(time.hour)
          ? Number(time.hour)
          : Number.NaN;
      const minute =
        typeof time?.minute === 'string' && /^\d{1,2}$/.test(time.minute)
          ? Number(time.minute)
          : Number.NaN;

      if (
        !Number.isInteger(hour) ||
        hour < 0 ||
        hour > 23 ||
        !Number.isInteger(minute) ||
        minute < 0 ||
        minute > 59
      ) {
        throw new HttpsError('invalid-argument', 'Et tidsrum indeholder et ugyldigt klokkeslæt');
      }

      return { hour: String(hour).padStart(2, '0'), minute: String(minute).padStart(2, '0') };
    };

    return { start: parseTime(period.start), end: parseTime(period.end) };
  };

  const timePeriods = input.timePeriods.map(parsePeriod);

  const minuteValue = (time: TimePeriod['start']) => Number(time.hour) * 60 + Number(time.minute);
  const sortedPeriods = [...timePeriods].sort(
    (first, second) => minuteValue(first.start) - minuteValue(second.start),
  );
  for (let index = 0; index < sortedPeriods.length; index++) {
    const period = sortedPeriods[index];
    if (minuteValue(period.start) >= minuteValue(period.end)) {
      throw new HttpsError('invalid-argument', 'Sluttid skal være efter starttid');
    }
    if (index > 0 && minuteValue(sortedPeriods[index - 1].end) > minuteValue(period.start)) {
      throw new HttpsError('invalid-argument', 'Tidsrum må ikke overlappe hinanden');
    }
  }

  if (input.dateBlocks !== undefined && !Array.isArray(input.dateBlocks)) {
    throw new HttpsError('invalid-argument', 'De blokerede datoer er ugyldige');
  }
  const dateBlocks = !Array.isArray(input.dateBlocks)
    ? existingDateBlocks
    : input.dateBlocks.map((value: unknown): BookingDateBlock => {
        if (typeof value !== 'object' || value === null) {
          throw new HttpsError('invalid-argument', 'En blokeret dato er ugyldig');
        }
        const block = value as { date?: unknown; timePeriod?: unknown; recurrence?: unknown };
        if (typeof block.date !== 'string' || !moment(block.date, 'YYYY-MM-DD', true).isValid()) {
          throw new HttpsError('invalid-argument', 'En blokeret dato er ugyldig');
        }
        const timePeriod = block.timePeriod === null ? null : parsePeriod(block.timePeriod);
        if (timePeriod && minuteValue(timePeriod.start) >= minuteValue(timePeriod.end)) {
          throw new HttpsError('invalid-argument', 'Sluttid skal være efter starttid');
        }
        const recurrence = block.recurrence === undefined ? 'none' : block.recurrence;
        if (
          recurrence !== 'none' &&
          recurrence !== 'weekly' &&
          recurrence !== 'monthly' &&
          recurrence !== 'yearly'
        ) {
          throw new HttpsError('invalid-argument', 'Gentagelsen er ugyldig');
        }
        return { date: block.date, timePeriod, recurrence };
      });

  return { blockedDays, timePeriods, dateBlocks };
};

export const setBookingAvailabilityEndpoint = createAdminEndpoint(async (req, res) => {
  const availability = parseBookingAvailability(req.body, await getDateBlocks());
  await setBookingAvailability(availability);
  res.json({ success: true });
});

export const deleteBooking = createAdminEndpoint(async (req, res) => {
  const id = req.body as string;
  const bookingDoc = await bookingsCollection.doc(id).get();
  const booking = bookingDoc.data() as Booking;

  if (!bookingDoc.exists) {
    throw new HttpsError('not-found', 'Booking findes ikke');
  }

  const formatBookingDate = (date: string): string => {
    return date ? date.split('-').reverse().join('-') : date;
  };

  const startHour = String(booking.timePeriod.start.hour).padStart(2, '0');
  const startMinute = String(booking.timePeriod.start.minute).padStart(2, '0');
  const endHour = String(booking.timePeriod.end.hour).padStart(2, '0');
  const endMinute = String(booking.timePeriod.end.minute).padStart(2, '0');
  const bookingTime = `${startHour}:${startMinute} - ${endHour}:${endMinute}`;

  await bookingDoc.ref
    .delete()
    .then(() => {
      sendMail(
        booking.email,
        'Aflyst booking',
        `<div style="font-family: Arial, sans-serif; background-color: #f5f7fb; padding: 24px;">
          <div style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 16px rgba(0, 0, 0, 0.08);">
            <div style="background-color: #0f172a; padding: 24px 32px; color: #ffffff;">
              <h2 style="margin: 0 0 8px; font-size: 24px;">Booking aflyst</h2>
              <p style="margin: 0; font-size: 15px; color: #cbd5e1;">Hej ${booking.firstName} ${booking.lastName}</p>
            </div>
            <div style="padding: 32px; color: #1f2937;">
              <p style="margin: 0 0 16px; font-size: 16px;">Din booking er blevet aflyst.</p>
              <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-left: 4px solid #2563eb; border-radius: 8px; padding: 16px 20px; margin-bottom: 20px;">
                <p style="margin: 0 0 8px; font-size: 15px;"><strong>Dato:</strong> ${formatBookingDate(booking.date)}</p>
                <p style="margin: 0 0 8px; font-size: 15px;"><strong>Tid:</strong> ${bookingTime}</p>
                <p style="margin: 0; font-size: 15px;"><strong>Service:</strong> ${booking.service}</p>
              </div>
              <p style="margin: 0 0 8px; font-size: 14px; color: #475569;">Hvis du har nogle spørgsmål er du meget velkommen til at kontakte mig via hjemmesiden.</p>
              <p style="margin: 0; font-size: 14px; color: #475569;">Venlig hilsen<br />Tobias Bastholm</p>
            </div>
            <div style="padding: 0 32px 24px;">
              <img src="https://tbfitness.dk/Tobias_Bastholm_Fitness_Logo.png" alt="Firma Logo" width="100%" style="display: block; max-width: 240px; margin: 0 auto;" />
            </div>
          </div>
        </div>`,
      );
    })
    .catch(() => {
      throw new HttpsError('unknown', 'Booking blev ikke slettet');
    });

  res.json();
});

export const editBooking = createAdminEndpoint(async (req, res) => {
  const data = req.body as Booking;
  const bookingDoc = await bookingsCollection.doc(data.id).get();

  if (!bookingDoc.exists) {
    throw new HttpsError('not-found', 'Booking findes ikke');
  }

  const existingBooking = bookingDoc.data() as Booking;

  const formatBookingDate = (date: string): string => {
    return date ? date.split('-').reverse().join('-') : date;
  };

  const formatBookingTime = (booking: Booking): string => {
    const startHour = String(booking.timePeriod.start.hour).padStart(2, '0');
    const startMinute = String(booking.timePeriod.start.minute).padStart(2, '0');
    const endHour = String(booking.timePeriod.end.hour).padStart(2, '0');
    const endMinute = String(booking.timePeriod.end.minute).padStart(2, '0');

    return `${startHour}:${startMinute} - ${endHour}:${endMinute}`;
  };

  const changes: string[] = [];

  if (existingBooking.date !== data.date) {
    changes.push(
      `<li><strong>Dato:</strong> ${formatBookingDate(existingBooking.date)} -> ${formatBookingDate(data.date)}</li>`,
    );
  }

  if (formatBookingTime(existingBooking) !== formatBookingTime(data)) {
    changes.push(
      `<li><strong>Tid:</strong> ${formatBookingTime(existingBooking)} -> ${formatBookingTime(data)}</li>`,
    );
  }

  if (existingBooking.service !== data.service) {
    changes.push(
      `<li><strong>Service:</strong> ${existingBooking.service} -> ${data.service}</li>`,
    );
  }

  await updateScheduledBooking(data);
  await Promise.resolve()
    .then(async () => {
      await sendMail(
        data.email,
        'Din booking er blevet ændret',
        `
        <div style="font-family: Arial, sans-serif; background-color: #f5f7fb; padding: 24px;">
          <div style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 16px rgba(0, 0, 0, 0.08);">
            <div style="background-color: #0f172a; padding: 24px 32px; color: #ffffff;">
              <h2 style="margin: 0 0 8px; font-size: 24px;">Booking ændret</h2>
              <p style="margin: 0; font-size: 15px; color: #cbd5e1;">Hej ${data.firstName} ${data.lastName}</p>
            </div>
            <div style="padding: 32px; color: #1f2937;">
              <p style="margin: 0 0 16px; font-size: 16px;">Din booking er blevet opdateret. Her er de ændringer, der er lavet:</p>
              <ul style="margin: 0 0 20px; padding-left: 20px; color: #475569;">
                ${changes.length > 0 ? changes.join('') : '<li>Din booking er blevet opdateret.</li>'}
              </ul>
              <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-left: 4px solid #2563eb; border-radius: 8px; padding: 16px 20px; margin-bottom: 20px;">
                <p style="margin: 0 0 8px; font-size: 15px;"><strong>Ny dato:</strong> ${formatBookingDate(data.date)}</p>
                <p style="margin: 0 0 8px; font-size: 15px;"><strong>Ny tid:</strong> ${formatBookingTime(data)}</p>
                <p style="margin: 0; font-size: 15px;"><strong>Service:</strong> ${data.service}</p>
              </div>
              <p style="margin: 0 0 8px; font-size: 14px; color: #475569;">Hvis du har nogle spørgsmål er du meget velkommen til at kontakte mig via hjemmesiden.</p>
              <p style="margin: 0; font-size: 14px; color: #475569;">Venlig hilsen<br />Tobias Bastholm</p>
            </div>
            <div style="padding: 0 32px 24px;">
              <img src="https://tbfitness.dk/Tobias_Bastholm_Fitness_Logo.png" alt="Firma Logo" width="100%" style="display: block; max-width: 240px; margin: 0 auto;" />
            </div>
          </div>
        </div>`,
      );
    })
    .catch(() => {
      throw new HttpsError('unknown', 'Booking blev ikke ændret');
    });

  res.json();
});

export const createCalendarBooking = createAdminEndpoint(async (req, res) => {
  const input = req.body as {
    uid?: unknown;
    date?: unknown;
    start?: unknown;
    durationMinutes?: unknown;
    serviceId?: unknown;
  } | null;
  if (
    !input ||
    typeof input.uid !== 'string' ||
    !input.uid ||
    input.uid.includes('/') ||
    typeof input.date !== 'string' ||
    typeof input.start !== 'string' ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.start) ||
    typeof input.durationMinutes !== 'number' ||
    !Number.isInteger(input.durationMinutes) ||
    !ADMIN_CALENDAR_BOOKING_DURATIONS.some((duration) => duration === input.durationMinutes) ||
    typeof input.serviceId !== 'string' ||
    !input.serviceId
  ) {
    throw new HttpsError('invalid-argument', 'Bookingoplysningerne er ugyldige');
  }
  const [hours, minutes] = input.start.split(':').map(Number);
  const endMinutes = hours * 60 + minutes + input.durationMinutes;
  const timePeriod: TimePeriod = {
    start: { hour: input.start.slice(0, 2), minute: input.start.slice(3) },
    end: {
      hour: String(Math.floor(endMinutes / 60)).padStart(2, '0'),
      minute: String(endMinutes % 60).padStart(2, '0'),
    },
  };
  if (!validBookingSlot(input.date, timePeriod)) {
    throw new HttpsError('invalid-argument', 'Dato eller tidsrum er ugyldigt');
  }
  const start = moment.tz(
    `${input.date} ${input.start}`,
    'YYYY-MM-DD HH:mm',
    true,
    'Europe/Copenhagen',
  );
  const endText = `${input.date} ${timePeriod.end.hour}:${timePeriod.end.minute}`;
  const end = moment.tz(endText, 'YYYY-MM-DD HH:mm', true, 'Europe/Copenhagen');
  if (
    !start.isValid() ||
    start.format('YYYY-MM-DD HH:mm') !== `${input.date} ${input.start}` ||
    !end.isValid() ||
    end.format('YYYY-MM-DD HH:mm') !== endText ||
    !end.isAfter(start) ||
    !start.isAfter(moment())
  ) {
    throw new HttpsError('invalid-argument', 'Vælg et gyldigt fremtidigt tidspunkt');
  }
  const service = (await commonGetServices()).find((item) => item.id === input.serviceId);
  if (!service || !service.title) throw new HttpsError('invalid-argument', 'Ydelsen findes ikke');
  const [profile, account] = await Promise.all([getUser(input.uid), getAuth().getUser(input.uid)]);
  if (!account.email || !profile.firstName || !profile.lastName) {
    throw new HttpsError('failed-precondition', 'Kundens profil mangler navn eller e-mail');
  }
  const data: BookingBase = {
    uid: input.uid,
    firstName: profile.firstName,
    lastName: profile.lastName,
    email: account.email,
    phoneNumber: profile.phoneNumber || '',
    date: input.date,
    timePeriod,
    service: service.title,
  };
  const ref = await createScheduledBooking(data);
  const booking: Booking = { ...data, id: ref.id };
  let notificationSent = false;
  try {
    await sendMail(data.email, 'Bekræftelse af booking', calendarBookingMail(data, 'created'));
    notificationSent = true;
  } catch (error) {
    console.error('Booking blev oprettet, men kundens mail kunne ikke sendes', error);
  }
  res.json({ booking, notificationSent });
});

const matchesExpectedSlot = (
  booking: Booking,
  expected: Pick<Booking, 'date' | 'timePeriod'>,
): boolean =>
  booking.date === expected.date &&
  booking.timePeriod.start.hour === expected.timePeriod.start.hour &&
  booking.timePeriod.start.minute === expected.timePeriod.start.minute &&
  booking.timePeriod.end.hour === expected.timePeriod.end.hour &&
  booking.timePeriod.end.minute === expected.timePeriod.end.minute;

const calendarRequest = (value: unknown) => {
  if (!value || typeof value !== 'object') {
    throw new HttpsError('invalid-argument', 'Bookingoplysningerne er ugyldige');
  }
  const input = value as {
    id?: unknown;
    expected?: { date?: string; timePeriod?: TimePeriod };
    date?: string;
    timePeriod?: TimePeriod;
  };
  if (
    typeof input.id !== 'string' ||
    !input.id ||
    input.id.includes('/') ||
    !input.expected ||
    !validBookingSlot(input.expected.date, input.expected.timePeriod)
  ) {
    throw new HttpsError('invalid-argument', 'Bookingoplysningerne er ugyldige');
  }
  return {
    id: input.id,
    expected: { date: input.expected.date, timePeriod: input.expected.timePeriod },
    date: input.date,
    timePeriod: input.timePeriod,
  };
};

const notifyCalendarChange = async (booking: Booking, cancelled: boolean): Promise<boolean> => {
  try {
    await sendMail(
      booking.email,
      cancelled ? 'Aflyst booking' : 'Din booking er blevet ændret',
      calendarBookingMail(booking, cancelled ? 'cancelled' : 'rescheduled'),
    );
    return true;
  } catch (error) {
    console.error('Booking blev ændret, men kundens mail kunne ikke sendes', error);
    return false;
  }
};

export const rescheduleCalendarBooking = createAdminEndpoint(async (req, res) => {
  const input = calendarRequest(req.body);
  if (!validBookingSlot(input.date, input.timePeriod)) {
    throw new HttpsError('invalid-argument', 'Dato eller tidsrum er ugyldigt');
  }
  const snapshot = await bookingsCollection.doc(input.id).get();
  if (!snapshot.exists) throw new HttpsError('not-found', 'Booking findes ikke');
  const proposed: Booking = {
    ...(snapshot.data() as Booking),
    id: input.id,
    date: input.date,
    timePeriod: input.timePeriod,
  };
  const current = await updateScheduledBooking(proposed, input.expected);
  const updated: Booking = { ...current, date: input.date, timePeriod: input.timePeriod };
  const notificationSent = await notifyCalendarChange(updated, false);
  res.json({ booking: updated, notificationSent });
});

export const cancelCalendarBooking = createAdminEndpoint(async (req, res) => {
  const input = calendarRequest(req.body);
  const ref = bookingsCollection.doc(input.id);
  const booking = await firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) throw new HttpsError('not-found', 'Booking findes ikke');
    const current = { ...snapshot.data(), id: input.id } as Booking;
    if (!matchesExpectedSlot(current, input.expected)) {
      throw new HttpsError('aborted', 'Bookingen er ændret. Opdater siden og prøv igen.');
    }
    transaction.delete(ref);
    return current;
  });
  const notificationSent = await notifyCalendarChange(booking, true);
  res.json({ notificationSent });
});
