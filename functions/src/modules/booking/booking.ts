import {
  BookedSlot,
  BookingAvailability,
  Booking,
  BookingBase,
  CancelBookingRequest,
  RescheduleBookingRequest,
  Service,
} from '@models/booking/interfaces';
import { DocumentReference, getFirestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import {
  getBlockedDays,
  getDateBlocks,
  getTimePeriods as getTimePeriodsConfig,
} from '../../shared/config/config.shared';
import { isDateBlocked } from '../../../../models/booking/booking-availability';
import { createAdminEndpoint, createAuthEndpoint, createPublicEndpoint } from '../../shared/http';
import { getUser } from '../auth/common/auth.common';
import { escapeMailText, sendMail } from '../mail/common/mail.common';
import {
  isSpecialMeetingService,
  SPECIAL_MEETING_DESCRIPTION_MAX_LENGTH,
} from '../../../../models/booking/booking-service';
import { commonGetBookings, commonGetServices } from './common/booking.common';
import { createScheduledBooking } from './common/booking-schedule.common';
import { createCalendarFeed } from './common/calendar-feed.common';
import moment = require('moment-timezone');

const firestore = getFirestore();
const bookingsCollection = firestore.collection('bookings');
const servicesCollection = firestore.collection('services');

export const getBookings = createAuthEndpoint(async (req, res) => {
  const bookings = await commonGetBookings();
  res.json(bookings);
});

export const getAvailability = createPublicEndpoint(async (req, res) => {
  const [timePeriods, blockedDays, dateBlocks] = await Promise.all([
    getTimePeriodsConfig(), getBlockedDays(), getDateBlocks(),
  ]);

  const availability: BookingAvailability = { blockedDays, timePeriods, dateBlocks };
  res.json(availability);
});

export const getBookedSlots = createPublicEndpoint(async (req, res) => {
  const bookings = await commonGetBookings();
  const today = moment().format('YYYY-MM-DD');

  const slots: BookedSlot[] = bookings
    .filter((booking) => booking.date && booking.date >= today)
    .map((booking) => ({
      date: booking.date,
      timePeriod: booking.timePeriod,
    }));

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
  const data = req.body as BookingBase;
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
  const bookingData: BookingBase = {
    ...data,
    serviceDescription: isSpecialMeeting ? serviceDescription : undefined,
  };
  const descriptionHtml = serviceDescription
    ? `<p style="margin: 12px 0 0; font-size: 15px; white-space: pre-wrap;"><strong>Beskrivelse:</strong><br />${escapeMailText(serviceDescription)}</p>`
    : '';
  const currentDate = moment();
  const chosenDate = moment(data.date, 'YYYY-MM-DD', true);

  if (!chosenDate.isValid()) {
    throw new HttpsError('invalid-argument', 'Den valgte dato er ugyldig');
  }
  if (chosenDate.diff(currentDate, 'days') < 2) {
    throw new HttpsError('out-of-range', 'Du kan tidligst booke 2 dage efter nuværende dato');
  }

  const chosenTimePeriod = data.timePeriod;
  const timePeriods = await getTimePeriodsConfig();
  const isPeriodValid = timePeriods.some((timePeriod) => {
    return (
      timePeriod.start.hour === chosenTimePeriod.start.hour &&
      timePeriod.start.minute === chosenTimePeriod.start.minute &&
      timePeriod.end.hour === chosenTimePeriod.end.hour &&
      timePeriod.end.minute === chosenTimePeriod.end.minute
    );
  });

  if (!isPeriodValid) {
    throw new HttpsError('invalid-argument', 'Det valgte tidsrum er ikke tilladt');
  }

  const blockedDays = await getBlockedDays();
  const chosenWeekDay = chosenDate.get('weekday');

  if (blockedDays.includes(chosenWeekDay)) {
    throw new HttpsError('unavailable', 'Den valgte dag er ikke tilladt');
  }

  const dateBlocks = await getDateBlocks();
  if (isDateBlocked(data.date, chosenTimePeriod, dateBlocks)) {
    throw new HttpsError('unavailable', 'Dette tidsrum er ikke tilgængeligt');
  }

  const abortBooking = async (booking: DocumentReference): Promise<void> => {
    await booking.delete();
    throw new HttpsError('aborted', 'Der skete en fejl. Din booking blev ikke oprettet');
  };

  const bookingDate = moment(data.date).format('DD-MM-YYYY');
  const bookingStartHour = String(data.timePeriod.start.hour).padStart(2, '0');
  const bookingStartMinute = String(data.timePeriod.start.minute).padStart(2, '0');
  const bookingEndHour = String(data.timePeriod.end.hour).padStart(2, '0');
  const bookingEndMinute = String(data.timePeriod.end.minute).padStart(2, '0');
  const bookingTime = `kl. ${bookingStartHour}:${bookingStartMinute} - ${bookingEndHour}:${bookingEndMinute}`;
  const accountManagementUrl =
    'https://tbfitness.dk/account-management#bookings-section';

  const bookingDoc = await createScheduledBooking(bookingData);
  const booking = await Promise.resolve(bookingDoc)
    .then(async (bookingDoc) => {
      return sendMail(
        data.email,
        'Bekræftelse af Booking',
        `<div style="font-family: Arial, sans-serif; background-color: #f5f7fb; padding: 24px;">
          <div style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 16px rgba(0, 0, 0, 0.08);">
            <div style="background-color: #0f172a; padding: 24px 32px; color: #ffffff;">
              <h2 style="margin: 0 0 8px; font-size: 24px;">Booking bekræftet</h2>
              <p style="margin: 0; font-size: 15px; color: #cbd5e1;">Hej ${data.firstName} ${data.lastName}</p>
            </div>
            <div style="padding: 32px; color: #1f2937;">
              <p style="margin: 0 0 16px; font-size: 16px;">Din booking er nu oprettet og er klar til at blive fulgt op.</p>
              <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-left: 4px solid #2563eb; border-radius: 8px; padding: 16px 20px; margin-bottom: 20px;">
                <p style="margin: 0 0 8px; font-size: 15px;"><strong>Navn:</strong> ${data.firstName} ${data.lastName}</p>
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
      )
        .then(async () => {
          return sendMail(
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
                    <p style="margin: 0 0 8px; font-size: 15px;"><strong>Navn:</strong> ${userProfile.firstName} ${userProfile.lastName}</p>
                    <p style="margin: 0 0 8px; font-size: 15px;"><strong>Dato:</strong> ${bookingDate}</p>
                    <p style="margin: 0 0 8px; font-size: 15px;"><strong>Tid:</strong> ${bookingTime}</p>
                    <p style="margin: 0; font-size: 15px;"><strong>Service:</strong> ${data.service}</p>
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
          )
            .then(async () => {
              const bookingSnap = await bookingDoc.get();
              return <Booking>{
                ...bookingSnap.data(),
                id: bookingDoc.id,
              };
            })
            .catch(async () => {
              await abortBooking(bookingDoc);
            });
        })
        .catch(async () => {
          await abortBooking(bookingDoc);
        });
    })
    .catch(() => {
      throw new HttpsError('aborted', 'Der skete en fejl. Din booking blev ikke oprettet');
    });

  res.json(booking);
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
