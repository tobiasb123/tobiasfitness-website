import {
  BookedSlot,
  BookingAvailability,
  Booking,
  BookingBase,
  CancelBookingRequest,
  RescheduleBookingRequest,
  Service,
  TimePeriod,
} from '@models/booking/interfaces';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { HttpsError } from 'firebase-functions/v2/https';
import {
  getBlockedDays,
  getDateBlocks,
  getTimePeriods as getTimePeriodsConfig,
} from '../../shared/config/config.shared';
import { earliestBookingDate, isDateBlocked, periodsOverlap } from '../../../../models/booking/booking-availability';
import { createAdminEndpoint, createAuthEndpoint, createPublicEndpoint } from '../../shared/http';
import { getUser } from '../auth/common/auth.common';
import { escapeMailText, sendMail } from '../mail/common/mail.common';
import {
  isSpecialMeetingService,
  SPECIAL_MEETING_DESCRIPTION_MAX_LENGTH,
} from '../../../../models/booking/booking-service';
import { calculateProgramPrice, isValidProgramSelection, programEndDate } from '../../../../models/booking/program-price';
import { commonGetBookings, commonGetServices } from './common/booking.common';
import {
  createScheduledBooking,
  reservationOverlaps,
  runScheduleTransaction,
  samePeriod,
  validBookingSlot,
} from './common/booking-schedule.common';
import { createCalendarFeed } from './common/calendar-feed.common';
import { calendarBookingMail } from './common/calendar-booking-mail.common';
import { assertFeeFreeChange } from './common/booking-fee.common';
import { markPendingProgramBookingReview } from '../customer-programs/common/pending-program-booking-review';
import { isMinor, isTestSigningEnabled } from '../contracts/test-signing';
import { CONTRACT_TEMPLATE } from '../contracts/contract-template';
import { programContractText } from '../contracts/program-draft';
import { createHash } from 'crypto';
import moment = require('moment-timezone');

const firestore = getFirestore();
const bookingsCollection = firestore.collection('bookings');
const servicesCollection = firestore.collection('services');

const parseReservationTime = (value: string): {hour: string; minute: string} => {
  const [hour, minute] = value.split(':');
  return {hour: String(hour).padStart(2, '0'), minute: String(minute).padStart(2, '0')};
};

const assertSelectableSlot = async (date: string, period: TimePeriod): Promise<void> => {
  if (!validBookingSlot(date, period)) {
    throw new HttpsError('invalid-argument', 'Dato eller tidsrum er ugyldigt');
  }
  const chosenDate = moment(date, 'YYYY-MM-DD', true);
  if (date < earliestBookingDate()) {
    throw new HttpsError('out-of-range', 'Du kan tidligst booke 2 dage efter nuværende dato');
  }
  const [timePeriods, blockedDays, dateBlocks] = await Promise.all([
    getTimePeriodsConfig(), getBlockedDays(), getDateBlocks(),
  ]);
  if (!timePeriods.some((item) =>
    item.start.hour === period.start.hour && item.start.minute === period.start.minute &&
    item.end.hour === period.end.hour && item.end.minute === period.end.minute)) {
    throw new HttpsError('invalid-argument', 'Det valgte tidsrum er ikke tilladt');
  }
  if (blockedDays.includes(chosenDate.day()) || isDateBlocked(date, period, dateBlocks)) {
    throw new HttpsError('unavailable', 'Dette tidsrum er ikke tilgængeligt');
  }
};

export const reserveBookingSlot = createAuthEndpoint(async (req, res, user) => {
  const data = req.body as {date?: unknown; timePeriod?: unknown; durationMinutes?: unknown};
  if (
    !data ||
    typeof data.date !== 'string' ||
    !moment(data.date, 'YYYY-MM-DD', true).isValid() ||
    !validBookingSlot(data.date, data.timePeriod as TimePeriod)
  ) {
    throw new HttpsError('invalid-argument', 'Dato eller tidsrum er ugyldigt');
  }

  const date = data.date;
  const timePeriod = data.timePeriod as TimePeriod;
  await assertSelectableSlot(date, timePeriod);
  const reservationRef = firestore.collection('bookingReservations').doc();
  const expiresAt = moment().add(15, 'minutes').toISOString() as string;
  await runScheduleTransaction(async (transaction) => {
    const lock = firestore.collection('booking-schedule-locks').doc(date);
    await transaction.get(lock);
    const bookingSnapshot = await transaction.get(bookingsCollection.where('date', '==', date));
    const reservationSnapshot = await transaction.get(
      firestore.collection('bookingReservations')
        .where('date', '==', date)
        .where('status', '==', 'active'),
    );
    const overlapsBooking = bookingSnapshot.docs.some((doc) => {
      const booking = doc.data() as Booking;
      return booking.status !== 'cancelled'
        && booking.status !== 'expired'
        && periodsOverlap(timePeriod, booking.timePeriod);
    });
    const now = moment();
    const overlapsReservation = reservationSnapshot.docs.some((doc) =>
      reservationOverlaps(doc.data(), timePeriod, now));
    if (overlapsBooking || overlapsReservation) {
      throw new HttpsError('already-exists', 'Dette tidsrum er ikke længere ledigt');
    }
    transaction.set(lock, {updatedAt: new Date()});
    transaction.create(reservationRef, {
      customerId: user.uid,
      date,
      startTime: `${timePeriod.start.hour}:${timePeriod.start.minute}`,
      endTime: `${timePeriod.end.hour}:${timePeriod.end.minute}`,
      status: 'active',
      expiresAt,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  });
  res.json({
    id: reservationRef.id,
    expiresAt,
  });
});

export const releaseBookingReservation = createAuthEndpoint(async (req, res, user) => {
  const id = String((req.body as {id?: unknown})?.id ?? '').trim();
  if (!id || id.includes('/')) {
    throw new HttpsError('invalid-argument', 'Reservationens id er ugyldigt');
  }
  const ref = firestore.collection('bookingReservations').doc(id);
  await runScheduleTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) {
      throw new HttpsError('not-found', 'Reservationen blev ikke fundet');
    }
    if (snapshot.data()?.customerId !== user.uid) {
      throw new HttpsError('permission-denied', 'Reservationen tilhører ikke denne bruger');
    }
    if (snapshot.data()?.status === 'released') {
      return;
    }
    if (snapshot.data()?.status !== 'active') {
      throw new HttpsError('failed-precondition', 'Reservationen kan ikke frigives');
    }
    transaction.update(ref, {
      status: 'released',
      updatedAt: new Date().toISOString(),
    });
  });
  res.json({id, success: true});
});

export const getBookings = createAuthEndpoint(async (req, res, user) => {
  const userProfile = await getUser(user.uid);
  const snapshot = userProfile.admin
    ? await bookingsCollection.get()
    : await bookingsCollection.where('uid', '==', user.uid).get();
  res.json(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
});

export const getAvailability = createPublicEndpoint(async (req, res) => {
  const [timePeriods, blockedDays, dateBlocks] = await Promise.all([
    getTimePeriodsConfig(), getBlockedDays(), getDateBlocks(),
  ]);

  const availability: BookingAvailability = { blockedDays, timePeriods, dateBlocks };
  res.json(availability);
});

export const getBookedSlots = createPublicEndpoint(async (req, res) => {
  const [bookings, reservationSnapshot] = await Promise.all([
    commonGetBookings(),
    firestore
      .collection('bookingReservations')
      .where('status', '==', 'active')
      .get(),
  ]);
  const today = moment().format('YYYY-MM-DD');

  const bookingSlots: BookedSlot[] = bookings
    .filter((booking) => booking.date && booking.date >= today)
    .filter((booking) => booking.status !== 'cancelled' && booking.status !== 'expired')
    .map((booking) => ({
      date: booking.date,
      timePeriod: booking.timePeriod,
    }));

  const now = moment();
  const reservationSlots: BookedSlot[] = reservationSnapshot.docs
    .map((doc) => doc.data())
    .filter((reservation) => typeof reservation.date === 'string')
    .filter((reservation) => reservation.date >= today)
    .filter((reservation) => {
      return typeof reservation.expiresAt === 'string'
        && moment(reservation.expiresAt).isAfter(now);
    })
    .map((reservation) => ({
      date: reservation.date as string,
      timePeriod: {
        start: parseReservationTime(reservation.startTime as string),
        end: parseReservationTime(reservation.endTime as string),
      },
    }));

  const slots = [...bookingSlots, ...reservationSlots];
  res.json(slots);
});

export const getCalendarFeed = createPublicEndpoint(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.set('Allow', 'GET, HEAD');
    res.status(405).send('Method Not Allowed');
    return;
  }
  const bookings = await commonGetBookings();
  let feed: string;
  try {
    feed = createCalendarFeed(bookings, new Date());
  } catch (error) {
    console.error('Kalenderfeedet kunne ikke genereres', error);
    throw new HttpsError('internal', 'Kalenderfeedet kunne ikke genereres');
  }
  res.set('Content-Type', 'text/calendar; charset=utf-8');
  res.set('Cache-Control', 'no-cache');
  res.set('X-Robots-Tag', 'noindex, nofollow');
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  res.send(feed);
});

export const newBooking = createAuthEndpoint(async (req, res, user) => {
  const userProfile = await getUser(user.uid);
  const data = req.body as BookingBase & { expectedPriceOre?: unknown };
  if (!data || !validBookingSlot(data.date, data.timePeriod)) {
    throw new HttpsError('invalid-argument', 'Dato eller tidsrum er ugyldigt');
  }
  if (typeof data.service !== 'string' || !data.service.trim()) {
    throw new HttpsError('invalid-argument', 'Ydelsen er ugyldig');
  }
  if (!user.email || typeof userProfile.firstName !== 'string' ||
      typeof userProfile.lastName !== 'string' || typeof userProfile.phoneNumber !== 'string') {
    throw new HttpsError('failed-precondition', 'Kundens profil mangler kontaktoplysninger');
  }
  const serviceDescription =
    typeof data.serviceDescription === 'string' ? data.serviceDescription.trim() : '';
  const isSpecialMeeting =
    typeof data.service === 'string' && isSpecialMeetingService(data.service);

  if (
    isSpecialMeeting &&
    (!serviceDescription || serviceDescription.length > SPECIAL_MEETING_DESCRIPTION_MAX_LENGTH)
  ) {
    throw new HttpsError(
      'invalid-argument',
      `Beskrivelsen skal være mellem 1 og ${SPECIAL_MEETING_DESCRIPTION_MAX_LENGTH} tegn`,
    );
  }
  const { programSelection, expectedPriceOre, ...bookingInput } = data;
  const bookingData: BookingBase = {
    ...bookingInput,
    uid: user.uid,
    firstName: userProfile.firstName,
    lastName: userProfile.lastName,
    email: user.email,
    phoneNumber: userProfile.phoneNumber,
    status: 'confirmed',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  delete bookingData.testGuardianPending;
  delete bookingData.testGuardianContractId;
  delete bookingData.priceEstimate;
  delete bookingData.trainingProgramId;
  delete bookingData.contractId;
  delete bookingData.singlePriceOre;
  delete bookingData.programStartDate;
  delete bookingData.bookingKind;
  delete bookingData.snapshot;
  delete bookingData.paymentStatus;
  delete bookingData.cancellationFeeOre;
  delete bookingData.googleCalendarEventId;
  let writeProgram: Parameters<typeof createScheduledBooking>[2];
  if (programSelection !== undefined) {
    const serviceId = typeof data.serviceId === 'string' ? data.serviceId.trim() : '';
    if (isSpecialMeeting || !serviceId || serviceId.includes('/') ||
        !programSelection || typeof programSelection !== 'object' ||
        !isValidProgramSelection(programSelection.months, programSelection.sessionsPerWeek)) {
      throw new HttpsError('invalid-argument', 'Forløbsvalget er ugyldigt');
    }
    const serviceDoc = await servicesCollection.doc(serviceId).get();
    const service = serviceDoc.data();
    if (!serviceDoc.exists || !service || service.active === false ||
        typeof service.title !== 'string' || isSpecialMeetingService(service.title) ||
        (data.service !== service.title &&
          data.service !== `${service.title} - ${service.time}`)) {
      throw new HttpsError('failed-precondition', 'Den valgte ydelse er ikke tilgængelig');
    }
    const estimate = calculateProgramPrice(programSelection.months, programSelection.sessionsPerWeek, 0);
    if (expectedPriceOre !== estimate.totalPriceOre) {
      throw new HttpsError('failed-precondition', 'Prisen har ændret sig. Gennemgå dit valg igen.');
    }
    if (data.bookingKind !== undefined && data.bookingKind !== 'program') {
      throw new HttpsError('invalid-argument', 'Bookingtypen passer ikke til forløbsvalget');
    }
    const startDate = typeof data.programStartDate === 'string' ? data.programStartDate : '';
    const endDate = programEndDate(startDate, estimate.months);
    if (!endDate || data.date < startDate || data.date > endDate) {
      throw new HttpsError('invalid-argument', 'Den første booking skal ligge inden for forløbets periode');
    }
    const fullName = `${userProfile.firstName} ${userProfile.lastName}`.trim();
    if (!fullName) throw new HttpsError('failed-precondition', 'Kundens navn mangler');
    const programRef = firestore.collection('trainingPrograms').doc();
    const quoteRef = firestore.collection('programPriceQuotes').doc();
    const contractRef = firestore.collection('contracts').doc();
    const now = new Date().toISOString();
    const acceptedDocumentText = programContractText({
      fullName,
      dateOfBirth: userProfile.dateOfBirth ?? '',
      email: user.email,
      phoneNumber: userProfile.phoneNumber,
      serviceName: service.title,
      price: estimate,
      startDate,
      endDate,
      contractId: contractRef.id,
    });
    writeProgram = (transaction, bookingId) => {
      transaction.create(quoteRef, {
        ...estimate, customerId: user.uid, status: 'draft', createdAt: now, createdBy: user.uid,
        trainingProgramId: programRef.id,
      });
      transaction.create(programRef, {
        customerId: user.uid, serviceId, serviceName: service.title, firstBookingId: bookingId,
        quoteId: quoteRef.id, contractId: contractRef.id, priceSnapshot: estimate,
        status: 'pending', kind: 'quote-draft-v1', priceStatus: 'proposed',
        createdBy: user.uid, createdAt: now, updatedAt: now,
      });
      transaction.create(contractRef, {
        customerId: user.uid, bookingId, trainingProgramId: programRef.id,
        templateId: CONTRACT_TEMPLATE.id, templateVersion: CONTRACT_TEMPLATE.version,
        status: 'draft', startDate, endDate, acceptedDocumentText,
        sha256: createHash('sha256').update(acceptedDocumentText, 'utf8').digest('hex'),
        createdBy: user.uid, createdAt: now, updatedAt: now,
      });
    };
    bookingData.bookingKind = 'program';
    bookingData.programStartDate = startDate;
    bookingData.trainingProgramId = programRef.id;
    bookingData.contractId = contractRef.id;
    bookingData.programSelection = {
      months: estimate.months,
      sessionsPerWeek: estimate.sessionsPerWeek,
    };
    bookingData.priceEstimate = estimate;
    if (isTestSigningEnabled() && isMinor(userProfile.dateOfBirth)) {
      bookingData.status = 'awaiting_guardian';
      bookingData.testGuardianPending = true;
    }
  } else if (data.bookingKind === 'single') {
    if (isSpecialMeeting) throw new HttpsError('invalid-argument', 'Vælg en træningsydelse til enkelttimen');
    const serviceId = typeof data.serviceId === 'string' ? data.serviceId.trim() : '';
    if (!serviceId || serviceId.includes('/')) throw new HttpsError('invalid-argument', 'Vælg en gyldig ydelse');
    const service = (await servicesCollection.doc(serviceId).get()).data();
    if (!service || service.active === false || typeof service.title !== 'string' ||
        isSpecialMeetingService(service.title) ||
        (data.service !== service.title && data.service !== `${service.title} - ${service.time}`)) {
      throw new HttpsError('failed-precondition', 'Den valgte ydelse er ikke tilgængelig');
    }
    const startMinutes = Number(data.timePeriod.start.hour) * 60 + Number(data.timePeriod.start.minute);
    const endMinutes = Number(data.timePeriod.end.hour) * 60 + Number(data.timePeriod.end.minute);
    if (endMinutes - startMinutes !== 60 || expectedPriceOre !== 50000) {
      throw new HttpsError('invalid-argument', 'En enkelttime skal vare 60 minutter og koster 500 kr.');
    }
    bookingData.bookingKind = 'single';
    bookingData.singlePriceOre = 50000;
  } else if (data.bookingKind !== undefined) {
    throw new HttpsError('invalid-argument', 'Bookingtypen er ugyldig');
  }
  if (isSpecialMeeting) {
    bookingData.serviceDescription = serviceDescription;
  } else {
    delete bookingData.serviceDescription;
  }
  const descriptionHtml = serviceDescription
    ? `<p style="margin: 12px 0 0; font-size: 15px; white-space: pre-wrap;"><strong>Beskrivelse:</strong><br />${escapeMailText(serviceDescription)}</p>`
    : '';
  await assertSelectableSlot(data.date, data.timePeriod);

  const bookingDate = moment(data.date).format('DD-MM-YYYY');
  const bookingStartHour = String(data.timePeriod.start.hour).padStart(2, '0');
  const bookingStartMinute = String(data.timePeriod.start.minute).padStart(2, '0');
  const bookingEndHour = String(data.timePeriod.end.hour).padStart(2, '0');
  const bookingEndMinute = String(data.timePeriod.end.minute).padStart(2, '0');
  const bookingTime = `kl. ${bookingStartHour}:${bookingStartMinute} - ${bookingEndHour}:${bookingEndMinute}`;
  const accountManagementUrl =
    'https://tbfitness.dk/account-management#bookings-section';

  const reservationId = typeof data.reservationId === 'string' ? data.reservationId.trim() : '';
  if (!reservationId || reservationId.includes('/')) {
    throw new HttpsError('invalid-argument', 'En gyldig reservation er påkrævet');
  }

  const bookingDoc = await createScheduledBooking(bookingData, {
    id: reservationId,
    customerId: user.uid,
  }, writeProgram);
  let notificationWarning: string | undefined;
  try {
    await sendMail(
        bookingData.email,
        bookingData.status === 'awaiting_guardian' ? 'TEST: Booking afventer værge' : 'Bekræftelse af Booking',
        `<div style="font-family: Arial, sans-serif; background-color: #f5f7fb; padding: 24px;">
          <div style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 16px rgba(0, 0, 0, 0.08);">
            <div style="background-color: #0f172a; padding: 24px 32px; color: #ffffff;">
              <h2 style="margin: 0 0 8px; font-size: 24px;">${bookingData.status === 'awaiting_guardian' ? 'TEST: Booking afventer værge' : 'Booking bekræftet'}</h2>
              <p style="margin: 0; font-size: 15px; color: #cbd5e1;">Hej ${escapeMailText(bookingData.firstName)} ${escapeMailText(bookingData.lastName)}</p>
            </div>
            <div style="padding: 32px; color: #1f2937;">
              <p style="margin: 0 0 16px; font-size: 16px;">${bookingData.status === 'awaiting_guardian' ? 'Dette er en lokal test. Bookingen er ikke endeligt bekræftet.' : 'Din booking er nu oprettet og er klar til at blive fulgt op.'}</p>
              <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-left: 4px solid #2563eb; border-radius: 8px; padding: 16px 20px; margin-bottom: 20px;">
                <p style="margin: 0 0 8px; font-size: 15px;"><strong>Navn:</strong> ${escapeMailText(bookingData.firstName)} ${escapeMailText(bookingData.lastName)}</p>
                <p style="margin: 0 0 8px; font-size: 15px;"><strong>Dato:</strong> ${bookingDate}</p>
                <p style="margin: 0; font-size: 15px;"><strong>Tid:</strong> ${bookingTime}</p>
                ${descriptionHtml}
              </div>
              <p style="margin: 0 0 16px; font-size: 15px;">Du kan administrere og få overblik over din booking direkte i din konto.</p>
              <p style="margin: 0 0 24px;">
                <a href="${accountManagementUrl}" style="display: inline-block; background-color: #2563eb; color: #ffffff; text-decoration: none; padding: 12px 20px; border-radius: 8px; font-weight: bold;">Gå til kontooversigt</a>
              </p>
              <p style="margin: 0 0 8px; font-size: 14px; color: #475569;">Hvis du ønsker at aflyse eller ændre din booking, skal du sende en mail til <a href="mailto:pt@tbfitness.dk" style="color: #2563eb; text-decoration: none;">pt@tbfitness.dk</a>.</p>
              <p style="margin: 0 0 8px; font-size: 14px; color: #475569;">Hvis du har nogle spørgsmål er du meget velkommen til at kontakte mig via hjemmesiden.</p>
              <p style="margin: 0; font-size: 14px; color: #475569;">Venlig hilsen<br />Tobias Bastholm</p>
            </div>
            <div style="padding: 0 32px 24px;">
              <img src="https://tbfitness.dk/Tobias_Bastholm_Fitness_Logo.png" alt="Firma Logo" width="100%" style="display: block; max-width: 240px; margin: 0 auto;" />
            </div>
          </div>
        </div>`,
    );
    await sendMail(
            'pt@tbfitness.dk',
            'Booking',
            `<div style="font-family: Arial, sans-serif; background-color: #f5f7fb; padding: 24px;">
              <div style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 16px rgba(0, 0, 0, 0.08);">
                <div style="background-color: #0f172a; padding: 24px 32px; color: #ffffff;">
                  <h2 style="margin: 0 0 8px; font-size: 24px;">Ny booking modtaget</h2>
                  <p style="margin: 0; font-size: 15px; color: #cbd5e1;">En ny booking er blevet oprettet</p>
                </div>
                <div style="padding: 32px; color: #1f2937;">
                  <p style="margin: 0 0 16px; font-size: 16px;">Her er detaljerne for den nye booking.</p>
                  <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-left: 4px solid #2563eb; border-radius: 8px; padding: 16px 20px; margin-bottom: 20px;">
                    <p style="margin: 0 0 8px; font-size: 15px;"><strong>Navn:</strong> ${escapeMailText(bookingData.firstName)} ${escapeMailText(bookingData.lastName)}</p>
                    <p style="margin: 0 0 8px; font-size: 15px;"><strong>Dato:</strong> ${bookingDate}</p>
                    <p style="margin: 0 0 8px; font-size: 15px;"><strong>Tid:</strong> ${bookingTime}</p>
                    <p style="margin: 0; font-size: 15px;"><strong>Service:</strong> ${escapeMailText(bookingData.service)}</p>
                    ${descriptionHtml}
                  </div>
                  <p style="margin: 0 0 8px; font-size: 14px; color: #475569;">Hvis kunden ønsker at aflyse eller ændre booking, skal de sende en mail til <a href="mailto:pt@tbfitness.dk" style="color: #2563eb; text-decoration: none;">pt@tbfitness.dk</a>.</p>
                  <p style="margin: 0; font-size: 14px; color: #475569;">Venlig hilsen<br />Tobias Bastholm</p>
                </div>
                <div style="padding: 0 32px 24px;">
                  <img src="https://tbfitness.dk/Tobias_Bastholm_Fitness_Logo.png" alt="Firma Logo" width="100%" style="display: block; max-width: 240px; margin: 0 auto;" />
                </div>
              </div>
            </div>`,
    );
  } catch (error) {
    console.error('Booking blev oprettet, men en bookingmail kunne ikke sendes', error);
    notificationWarning = 'Din booking er registreret, men en bookingmail kunne ikke sendes.';
  }

  res.json({ ...bookingData, id: bookingDoc.id, ...(notificationWarning ? { notificationWarning } : {}) });
});

export const getServices = createPublicEndpoint(async (req, res) => {
  res.json(await commonGetServices());
});

export const updateService = createAdminEndpoint(async (req, res) => {
  const input = req.body as Partial<Service>;
  const id = typeof input.id === 'string' ? input.id.trim() : '';
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  const price = typeof input.price === 'string' ? input.price.trim() : '';
  const time = typeof input.time === 'string' ? input.time.trim() : '';
  const description = typeof input.description === 'string' ? input.description.trim() : '';
  const image = typeof input.image === 'string' ? input.image.trim() : '';
  const discountPercent = input.discountPercent ?? 0;

  if (!id || !title || !price || !time || !description || !image || image.startsWith('data:')) {
    throw new HttpsError('invalid-argument', 'Ydelsens oplysninger er ugyldige');
  }

  if (!Number.isInteger(discountPercent) || discountPercent < 0 || discountPercent > 100) {
    throw new HttpsError('invalid-argument', 'Rabatten skal være mellem 0 og 100 procent');
  }

  const updatedFields: Omit<Service, 'id'> = {
    title,
    price,
    time,
    description,
    image,
    discountPercent,
  };
  const servicesSnapshot = await servicesCollection.get();
  const serviceDocument = servicesSnapshot.docs.find((document) => {
    const data = document.data();
    if (Array.isArray(data.data)) {
      return data.data.some(
        (service: unknown) =>
          typeof service === 'object' &&
          service !== null &&
          'id' in service &&
          (service as { id?: unknown }).id === id,
      );
    }

    return document.id === id;
  });

  if (!serviceDocument) {
    throw new HttpsError('not-found', 'Ydelsen findes ikke');
  }

  await firestore.runTransaction(async (transaction) => {
    const currentDocument = await transaction.get(serviceDocument.ref);
    const data = currentDocument.data();

    if (!data) {
      throw new HttpsError('not-found', 'Ydelsen findes ikke');
    }

    if (Array.isArray(data.data)) {
      const currentServices = data.data as Service[];
      if (!currentServices.some((service) => service.id === id)) {
        throw new HttpsError('not-found', 'Ydelsen findes ikke');
      }

      transaction.update(serviceDocument.ref, {
        data: currentServices.map((service) =>
          service.id === id ? { ...service, ...updatedFields } : service,
        ),
      });
      return;
    }

    if (serviceDocument.id !== id) {
      throw new HttpsError('not-found', 'Ydelsen findes ikke');
    }

    transaction.update(serviceDocument.ref, updatedFields);
  });

  res.json({ id, ...updatedFields });
});

export const createService = createAdminEndpoint(async (req, res) => {
  const input = req.body as Partial<Service>;
  const id = typeof input.id === 'string' ? input.id.trim() : '';
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  const price = typeof input.price === 'string' ? input.price.trim() : '';
  const time = typeof input.time === 'string' ? input.time.trim() : '';
  const description = typeof input.description === 'string' ? input.description.trim() : '';
  const image = typeof input.image === 'string' ? input.image.trim() : '';
  const discountPercent = input.discountPercent ?? 0;

  if (
    !id ||
    id.includes('/') ||
    !title ||
    !price ||
    !time ||
    !description ||
    !image ||
    image.startsWith('data:')
  ) {
    throw new HttpsError('invalid-argument', 'Ydelsens oplysninger er ugyldige');
  }

  if (!Number.isInteger(discountPercent) || discountPercent < 0 || discountPercent > 100) {
    throw new HttpsError('invalid-argument', 'Rabatten skal være mellem 0 og 100 procent');
  }

  const fields: Omit<Service, 'id'> = { title, price, time, description, image, discountPercent };
  await servicesCollection.doc(id).create(fields);

  res.json({ id, ...fields });
});

export const deleteService = createAdminEndpoint(async (req, res) => {
  const input = req.body as { id?: unknown };
  const id = typeof input.id === 'string' ? input.id.trim() : '';

  if (!id || id.includes('/')) {
    throw new HttpsError('invalid-argument', 'Ydelsens id er ugyldigt');
  }

  const servicesSnapshot = await servicesCollection.get();
  const serviceDocument = servicesSnapshot.docs.find((document) => {
    const data = document.data();
    if (Array.isArray(data.data)) {
      return data.data.some(
        (service: unknown) =>
          typeof service === 'object' &&
          service !== null &&
          (service as { id?: unknown }).id === id,
      );
    }

    return document.id === id;
  });

  if (!serviceDocument) {
    throw new HttpsError('not-found', 'Ydelsen findes ikke');
  }

  const data = serviceDocument.data();
  if (Array.isArray(data.data)) {
    await serviceDocument.ref.update({
      data: (data.data as Service[]).filter((service) => service.id !== id),
    });
  } else {
    await serviceDocument.ref.delete();
  }

  res.json({ id });
});

const parseBookingStart = (booking: Booking): moment.Moment => {
  const hour = Number(booking.timePeriod.start.hour);
  const minute = Number(booking.timePeriod.start.minute);
  return moment.tz(`${booking.date} ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`, 'YYYY-MM-DD HH:mm', 'Europe/Copenhagen');
};

export const calculateCancellationFee = createAuthEndpoint(async (req, res, user) => {
  const bookingId = String((req.body as { bookingId?: unknown })?.bookingId ?? '').trim();
  if (!bookingId || bookingId.includes('/')) {
    throw new HttpsError('invalid-argument', 'Bookingens id er ugyldigt');
  }
  const snapshot = await bookingsCollection.doc(bookingId).get();
  if (!snapshot.exists) {
    throw new HttpsError('not-found', 'Booking findes ikke');
  }
  const booking = { ...snapshot.data(), id: snapshot.id } as Booking;
  if (booking.uid !== user.uid) {
    throw new HttpsError('permission-denied', 'Du har ikke adgang til denne booking');
  }
  if (!['pending', 'confirmed', 'awaiting_contract', 'awaiting_guardian'].includes(booking.status ?? 'confirmed') ||
      !validBookingSlot(booking.date, booking.timePeriod)) {
    throw new HttpsError('failed-precondition', 'Denne booking kan ikke aflyses');
  }
  const hoursUntilStart = assertFeeFreeChange(parseBookingStart(booking), moment());
  res.json({
    feeOre: 0,
    hoursUntilStart,
    thresholdHours: 24,
    bookingDate: booking.date,
    bookingTimePeriod: booking.timePeriod,
  });
});

export const cancelBooking = createAuthEndpoint(async (req, res, user) => {
  const body = req.body as { bookingId?: unknown; confirmed?: unknown; idempotencyKey?: unknown };
  const bookingId = typeof body.bookingId === 'string' ? body.bookingId.trim() : '';
  if (!bookingId || bookingId.includes('/') || body.confirmed !== true) {
    throw new HttpsError('invalid-argument', 'Aflysningen skal bekræftes');
  }
  const ref = bookingsCollection.doc(bookingId);
  const result = await firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) {
      throw new HttpsError('not-found', 'Booking findes ikke');
    }
    const booking = { ...snapshot.data(), id: snapshot.id } as Booking;
    if (booking.uid !== user.uid) {
      throw new HttpsError('permission-denied', 'Du har ikke adgang til denne booking');
    }
    if (!['pending', 'confirmed', 'awaiting_contract', 'awaiting_guardian'].includes(booking.status ?? 'confirmed')) {
      throw new HttpsError('failed-precondition', 'Denne booking kan ikke aflyses');
    }
    const now = moment();
    if (!validBookingSlot(booking.date, booking.timePeriod)) {
      throw new HttpsError('failed-precondition', 'Bookingens dato eller tidspunkt er ugyldigt');
    }
    const hoursUntilStart = assertFeeFreeChange(parseBookingStart(booking), now);
    const feeOre = 0;
    const nowIso = now.toISOString();
    await markPendingProgramBookingReview(
      transaction, booking, bookingId, 'first_booking_cancelled', nowIso,
    );
    transaction.update(ref, {
      status: 'cancelled',
      cancelledAt: nowIso,
      cancellationFeeOre: feeOre,
      updatedAt: nowIso,
      rescheduleHistory: FieldValue.arrayUnion({
        type: 'cancelled',
        at: nowIso,
        uid: user.uid,
      }),
    });
    transaction.create(firestore.collection('bookingEvents').doc(), {
      bookingId,
      customerId: user.uid,
      type: 'cancelled',
      at: nowIso,
      feeOre,
      uid: user.uid,
    });
    return { feeOre, hoursUntilStart };
  });

  await sendMail(
    (await getUser(user.uid)).email,
    'Din booking er aflyst',
    `<p>Din booking er aflyst. ${result.feeOre > 0
      ? `Der er registreret et afbudsgebyr på ${(result.feeOre / 100).toLocaleString('da-DK')} kr.`
      : 'Der opkræves ikke afbudsgebyr.'}</p>`,
  ).catch((): undefined => undefined);
  res.json({
    id: bookingId,
    status: 'cancelled',
    feeOre: result.feeOre,
  });
});

export const rescheduleBooking = createAuthEndpoint(async (req, res, user) => {
  const body = req.body as {
    bookingId?: unknown;
    requestedDate?: unknown;
    requestedTime?: unknown;
    confirmed?: unknown;
    expectedBooking?: {date?: unknown; timePeriod?: TimePeriod};
  };
  const bookingId = typeof body.bookingId === 'string' ? body.bookingId.trim() : '';
  const requestedDate = typeof body.requestedDate === 'string' ? body.requestedDate : '';
  const requestedTime = typeof body.requestedTime === 'string' ? body.requestedTime.trim() : '';
  if (!bookingId || bookingId.includes('/') || body.confirmed !== true) {
    throw new HttpsError('invalid-argument', 'Ombookingen skal bekræftes');
  }
  const expectedBooking = body.expectedBooking;
  if (!expectedBooking || typeof expectedBooking.date !== 'string' ||
      !expectedBooking.timePeriod || !validBookingSlot(expectedBooking.date, expectedBooking.timePeriod)) {
    throw new HttpsError('invalid-argument', 'Den oprindelige booking skal bekræftes');
  }
  const expectedPeriod = expectedBooking.timePeriod;
  if (!moment(requestedDate, 'YYYY-MM-DD', true).isValid()) {
    throw new HttpsError('invalid-argument', 'Den nye dato er ugyldig');
  }
  const match = /^([01]\d|2[0-3]):([0-5]\d)\s+-\s+([01]\d|2[0-3]):([0-5]\d)$/.exec(requestedTime);
  if (!match) {
    throw new HttpsError('invalid-argument', 'Det nye tidsrum er ugyldigt');
  }
  const timePeriod: TimePeriod = {
    start: { hour: match[1], minute: match[2] },
    end: { hour: match[3], minute: match[4] },
  };
  if (!validBookingSlot(requestedDate, timePeriod)) {
    throw new HttpsError('invalid-argument', 'Det nye tidsrum er ugyldigt');
  }
  await assertSelectableSlot(requestedDate, timePeriod);
  const ref = bookingsCollection.doc(bookingId);
  const result = await runScheduleTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) {
      throw new HttpsError('not-found', 'Booking findes ikke');
    }
    const booking = { ...snapshot.data(), id: snapshot.id } as Booking;
    if (booking.uid !== user.uid) {
      throw new HttpsError('permission-denied', 'Du har ikke adgang til denne booking');
    }
    if (!['pending', 'confirmed', 'awaiting_contract', 'awaiting_guardian'].includes(booking.status ?? 'confirmed')) {
      throw new HttpsError('failed-precondition', 'Denne booking kan ikke ombookes');
    }
    if (!validBookingSlot(booking.date, booking.timePeriod)) {
      throw new HttpsError('failed-precondition', 'Bookingens dato eller tidspunkt er ugyldigt');
    }
    if (booking.date !== expectedBooking.date ||
        !samePeriod(booking.timePeriod, expectedPeriod)) {
      throw new HttpsError('aborted', 'Bookingen er ændret. Opdater siden og prøv igen.');
    }
    const now = moment();
    assertFeeFreeChange(parseBookingStart(booking), now);
    if (booking.date === requestedDate && samePeriod(booking.timePeriod, timePeriod)) {
      throw new HttpsError('failed-precondition', 'Vælg en anden dato eller et andet tidspunkt');
    }
    const lock = firestore.collection('booking-schedule-locks').doc(requestedDate);
    await transaction.get(lock);
    const existing = await transaction.get(bookingsCollection.where('date', '==', requestedDate));
    const activeReservations = await transaction.get(firestore.collection('bookingReservations')
      .where('date', '==', requestedDate).where('status', '==', 'active'));
    if (existing.docs.some((doc) => doc.id !== bookingId
      && periodsOverlap(timePeriod, (doc.data() as Booking).timePeriod)
      && (doc.data() as Booking).status !== 'cancelled'
      && (doc.data() as Booking).status !== 'expired') ||
      activeReservations.docs.some((doc) => reservationOverlaps(doc.data(), timePeriod, moment()))) {
      throw new HttpsError('already-exists', 'Det nye tidsrum er ikke ledigt');
    }
    const feeOre = 0;
    const nowIso = now.toISOString();
    await markPendingProgramBookingReview(
      transaction, booking, bookingId, 'first_booking_rescheduled', nowIso,
    );
    transaction.set(lock, { updatedAt: new Date() });
    transaction.update(ref, {
      date: requestedDate,
      timePeriod,
      updatedAt: nowIso,
      rescheduleHistory: FieldValue.arrayUnion({
        type: 'rescheduled',
        at: nowIso,
        fromDate: booking.date,
        fromTimePeriod: booking.timePeriod,
        toDate: requestedDate,
        toTimePeriod: timePeriod,
        uid: user.uid,
        feeOre,
      }),
    });
    transaction.create(firestore.collection('bookingEvents').doc(), {
      bookingId,
      customerId: user.uid,
      type: 'rescheduled',
      at: nowIso,
      fromDate: booking.date,
      fromTimePeriod: booking.timePeriod,
      toDate: requestedDate,
      toTimePeriod: timePeriod,
      feeOre,
      uid: user.uid,
    });
    return { feeOre, booking: { ...booking, date: requestedDate, timePeriod } };
  });
  let notificationWarning: string | undefined;
  try {
    const account = await getAuth().getUser(user.uid);
    if (!account.email) {
      throw new Error('Kundens login mangler en e-mailadresse');
    }
    await sendMail(
      account.email,
      'Din booking er blevet ændret',
      calendarBookingMail(result.booking, 'rescheduled'),
    );
  } catch (error) {
    console.error('Booking blev ombooket, men kundens mail kunne ikke sendes', error);
    notificationWarning = 'Din booking er ombooket, men bekræftelsesmailen kunne ikke sendes.';
  }
  res.json({
    id: bookingId,
    date: requestedDate,
    timePeriod,
    feeOre: result.feeOre,
    ...(notificationWarning ? { notificationWarning } : {}),
  });
});

export const sendRescheduleMail = createAuthEndpoint(async (req, res, user) => {
  const data = req.body as RescheduleBookingRequest;
  const bookingDoc = await bookingsCollection.doc(data.bookingId).get();

  if (!bookingDoc.exists) {
    throw new HttpsError('not-found', 'Booking findes ikke');
  }

  const booking = {
    ...(bookingDoc.data() as Booking),
    id: bookingDoc.id,
  };

  if (booking.uid !== user.uid) {
    throw new HttpsError('permission-denied', 'Du har ikke adgang til denne booking');
  }

  const userProfile = await getUser(user.uid);
  const requestedDate = moment(data.requestedDate).isValid()
    ? moment(data.requestedDate).format('DD-MM-YYYY')
    : data.requestedDate;

  await sendMail(
    'pt@tbfitness.dk',
    `Ønske om omlægning af booking - ${booking.service}`,
    `<div style="font-family: Arial, sans-serif; background-color: #f5f7fb; padding: 24px;">
      <div style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 16px rgba(0, 0, 0, 0.08);">
        <div style="background-color: #0f172a; padding: 24px 32px; color: #ffffff;">
          <h2 style="margin: 0 0 8px; font-size: 24px;">Ønske om omlægning</h2>
          <p style="margin: 0; font-size: 15px; color: #cbd5e1;">En kunde ønsker at flytte en booking</p>
        </div>
        <div style="padding: 32px; color: #1f2937;">
          <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-left: 4px solid #2563eb; border-radius: 8px; padding: 16px 20px; margin-bottom: 20px;">
            <p style="margin: 0 0 8px; font-size: 15px;"><strong>Navn:</strong> ${userProfile.firstName} ${userProfile.lastName}</p>
            <p style="margin: 0 0 8px; font-size: 15px;"><strong>Email:</strong> ${booking.email}</p>
            <p style="margin: 0 0 8px; font-size: 15px;"><strong>Service:</strong> ${booking.service}</p>
            <p style="margin: 0 0 8px; font-size: 15px;"><strong>Nuværende dato:</strong> ${moment(booking.date).format('DD-MM-YYYY')}</p>
            <p style="margin: 0 0 8px; font-size: 15px;"><strong>Nuværende tid:</strong> ${String(booking.timePeriod.start.hour).padStart(2, '0')}:${String(booking.timePeriod.start.minute).padStart(2, '0')} - ${String(booking.timePeriod.end.hour).padStart(2, '0')}:${String(booking.timePeriod.end.minute).padStart(2, '0')}</p>
            <p style="margin: 0 0 8px; font-size: 15px;"><strong>Ønsket ny dato:</strong> ${requestedDate}</p>
            <p style="margin: 0; font-size: 15px;"><strong>Ønsket ny tid:</strong> ${data.requestedTime}</p>
          </div>
          <p style="margin: 0; font-size: 14px; color: #475569;">Forespørgslen er sendt fra kontooversigten.</p>
        </div>
      </div>
    </div>`,
  );

  res.json({ success: true });
});

export const sendCancellationMail = createAuthEndpoint(async (req, res, user) => {
  const data = req.body as CancelBookingRequest;
  const bookingDoc = await bookingsCollection.doc(data.bookingId).get();

  if (!bookingDoc.exists) {
    throw new HttpsError('not-found', 'Booking findes ikke');
  }

  const booking = {
    ...(bookingDoc.data() as Booking),
    id: bookingDoc.id,
  };

  if (booking.uid !== user.uid) {
    throw new HttpsError('permission-denied', 'Du har ikke adgang til denne booking');
  }

  const userProfile = await getUser(user.uid);
  const bookingDate = moment(booking.date).isValid()
    ? moment(booking.date).format('DD-MM-YYYY')
    : booking.date;
  const bookingTime = `${String(booking.timePeriod.start.hour).padStart(2, '0')}:${String(booking.timePeriod.start.minute).padStart(2, '0')} - ${String(booking.timePeriod.end.hour).padStart(2, '0')}:${String(booking.timePeriod.end.minute).padStart(2, '0')}`;

  await sendMail(
    'pt@tbfitness.dk',
    `Ønske om aflysning af booking - ${booking.service}`,
    `<div style="font-family: Arial, sans-serif; background-color: #f5f7fb; padding: 24px;">
      <div style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 16px rgba(0, 0, 0, 0.08);">
        <div style="background-color: #0f172a; padding: 24px 32px; color: #ffffff;">
          <h2 style="margin: 0 0 8px; font-size: 24px;">Ønske om aflysning</h2>
          <p style="margin: 0; font-size: 15px; color: #cbd5e1;">En kunde ønsker at aflyse en booking</p>
        </div>
        <div style="padding: 32px; color: #1f2937;">
          <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-left: 4px solid #ef4444; border-radius: 8px; padding: 16px 20px; margin-bottom: 20px;">
            <p style="margin: 0 0 8px; font-size: 15px;"><strong>Navn:</strong> ${userProfile.firstName} ${userProfile.lastName}</p>
            <p style="margin: 0 0 8px; font-size: 15px;"><strong>Email:</strong> ${booking.email}</p>
            <p style="margin: 0 0 8px; font-size: 15px;"><strong>Service:</strong> ${booking.service}</p>
            <p style="margin: 0 0 8px; font-size: 15px;"><strong>Dato:</strong> ${bookingDate}</p>
            <p style="margin: 0; font-size: 15px;"><strong>Tid:</strong> ${bookingTime}</p>
          </div>
          <p style="margin: 0; font-size: 14px; color: #475569;">Forespørgslen er sendt fra kontooversigten.</p>
        </div>
      </div>
    </div>`,
  );

  res.json({ success: true });
});
