const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');
const build = process.env.BOOKING_TEST_BUILD || path.join(__dirname, '..', 'lib');
const { isDateBlocked, periodsOverlap } = require(path.join(build, 'models/booking/booking-availability'));
require('moment/locale/da');
const moment = require('moment-timezone');
moment.locale('da');
moment.tz.setDefault('Europe/Copenhagen');

const firestoreHost = process.env.BOOKING_TEST_FIRESTORE_HOST || '127.0.0.1:8080';
const authHost = process.env.BOOKING_TEST_AUTH_HOST || '127.0.0.1:9099';
const projectId = process.env.BOOKING_TEST_PROJECT || 'demo-tbfitness';
const functionsUrl = process.env.BOOKING_TEST_FUNCTIONS_URL ||
  'http://127.0.0.1:5001/demo-tbfitness/europe-west1';
assert.match(firestoreHost, /^127\.0\.0\.1:\d+$/);
assert.match(authHost, /^127\.0\.0\.1:\d+$/);
assert.match(projectId, /^demo-[a-z0-9-]+$/);
assert.match(functionsUrl, /^http:\/\/127\.0\.0\.1:\d+(?:\/[a-zA-Z0-9_-]+)*$/);
process.env.FIRESTORE_EMULATOR_HOST = firestoreHost;
process.env.FIREBASE_AUTH_EMULATOR_HOST = authHost;
initializeApp({ projectId });
const firestore = getFirestore();
const marker = `ReservationTest${Date.now()}`;
const serviceId = marker.toLowerCase();
const clients = [];

async function request(url, options) {
  const response = await fetch(url, options);
  return { status: response.status, body: await response.json() };
}

async function post(path, client, body, base = functionsUrl) {
  return request(`${base}/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${client.token}` },
    body: JSON.stringify(body),
  });
}

async function createClient(label, admin = false) {
  const email = `${serviceId}-${label}@example.invalid`;
  const result = await request(
    `http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'fictitious-test-password', returnSecureToken: true }),
    },
  );
  assert.equal(result.status, 200);
  const client = { uid: result.body.localId, token: result.body.idToken, email };
  clients.push(client);
  await firestore.collection('users').doc(client.uid).create({
    firstName: marker, lastName: label, email, phoneNumber: '12345678', admin,
  });
  return client;
}

function bookingBody(client, slot, reservationId) {
  return {
    ...slot, uid: client.uid, firstName: marker, lastName: 'Test',
    email: client.email, phoneNumber: '12345678', service: 'Testforløb', reservationId,
  };
}

async function availableSlots(count) {
  const availability = await request(`${functionsUrl}/booking-getAvailability`);
  const booked = await request(`${functionsUrl}/booking-getBookedSlots`);
  assert.equal(availability.status, 200);
  assert.equal(booked.status, 200);
  const slots = [];
  const date = new Date('2081-01-01T12:00:00Z');
  for (let i = 0; i < 366 && slots.length < count; i++) {
    const dateString = date.toISOString().slice(0, 10);
    if (!availability.body.blockedDays.includes(date.getUTCDay())) {
      const period = availability.body.timePeriods.find((candidate) =>
        !isDateBlocked(dateString, candidate, availability.body.dateBlocks) &&
        !booked.body.some((entry) => entry.date === dateString &&
          periodsOverlap(entry.timePeriod, candidate)));
      if (period) slots.push({ date: dateString, timePeriod: period });
    }
    date.setUTCDate(date.getUTCDate() + 1);
  }
  assert.equal(slots.length, count, 'Not enough free test dates');
  return slots;
}

async function testMailFailure(client, slot, rescheduleSlot) {
  const mail = require(path.join(build, 'functions/src/modules/mail/common/mail.common'));
  const originalSendMail = mail.sendMail;
  const originalConsoleError = console.error;
  const originalNow = moment.now;
  let logged = false;
  mail.sendMail = async () => { throw new Error('Simulated mail failure'); };
  console.error = () => { logged = true; };
  const handlers = require(path.join(build, 'functions/src/modules/booking/booking'));
  const server = http.createServer((req, res) => {
    let payload = '';
    req.on('data', (chunk) => { payload += chunk; });
    req.on('end', () => {
      req.body = JSON.parse(payload);
      res.status = (status) => { res.statusCode = status; return res; };
      res.json = (value) => {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(value));
      };
      (req.url === '/reschedule' ? handlers.rescheduleBooking : handlers.newBooking)(req, res);
    });
  });
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const reservation = await post('booking-reserveBookingSlot', client, slot);
    assert.equal(reservation.status, 200);
    const simulatedNow = moment.tz(`${slot.date} 21:00`, 'YYYY-MM-DD HH:mm', 'Europe/Copenhagen')
      .subtract(2, 'days').valueOf();
    await firestore.collection('bookingReservations').doc(reservation.body.id).update({
      expiresAt: new Date(simulatedNow + 15 * 60 * 1000).toISOString(),
    });
    moment.now = () => simulatedNow;
    const response = await post('', client, bookingBody(client, slot, reservation.body.id),
      `http://127.0.0.1:${server.address().port}`);
    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.match(response.body.notificationWarning, /bookingmail/);
    assert.equal((await firestore.collection('bookings').doc(response.body.id).get()).exists, true);
    assert.equal((await firestore.collection('bookingReservations').doc(reservation.body.id).get()).data().status,
      'consumed');
    assert.equal(logged, true);
    moment.now = originalNow;
    logged = false;
    const changed = await post('reschedule', client, {
      bookingId: response.body.id,
      requestedDate: rescheduleSlot.date,
      requestedTime: `${rescheduleSlot.timePeriod.start.hour}:${rescheduleSlot.timePeriod.start.minute} - ` +
        `${rescheduleSlot.timePeriod.end.hour}:${rescheduleSlot.timePeriod.end.minute}`,
      expectedBooking: slot,
      confirmed: true,
    }, `http://127.0.0.1:${server.address().port}`);
    assert.equal(changed.status, 200, JSON.stringify(changed.body));
    assert.match(changed.body.notificationWarning, /ombooket.*bekræftelsesmailen/);
    const saved = (await firestore.collection('bookings').doc(response.body.id).get()).data();
    assert.equal(saved.date, rescheduleSlot.date);
    assert.equal(saved.rescheduleHistory.length, 1);
    assert.equal((await firestore.collection('bookingEvents').where('bookingId', '==', response.body.id).get()).size, 1);
    assert.equal(logged, true);
  } finally {
    mail.sendMail = originalSendMail;
    console.error = originalConsoleError;
    moment.now = originalNow;
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

async function main() {
  try {
    const first = await createClient('first');
    const second = await createClient('second');
    const admin = await createClient('admin', true);
    await firestore.collection('services').doc(serviceId).create({
      title: 'Testforløb', price: '500 kr.', time: '60 min.',
      description: 'Kun lokal test', image: '/test.png',
    });
    const slots = await availableSlots(11);
    assert.equal((await post('booking-reserveBookingSlot', first, {
      date: '2020-01-01', timePeriod: slots[0].timePeriod,
    })).status, 400);
    assert.equal((await post('booking-reserveBookingSlot', first, {
      date: slots[0].date,
      timePeriod: { start: { hour: '00', minute: '00' }, end: { hour: '23', minute: '59' } },
    })).status, 400);
    const config = await request(`${functionsUrl}/booking-getAvailability`);
    if (config.body.blockedDays.length) {
      const blocked = new Date('2081-01-01T12:00:00Z');
      while (!config.body.blockedDays.includes(blocked.getUTCDay())) {
        blocked.setUTCDate(blocked.getUTCDate() + 1);
      }
      assert.equal((await post('booking-reserveBookingSlot', first, {
        date: blocked.toISOString().slice(0, 10), timePeriod: slots[0].timePeriod,
      })).status, 503);
    }

    const competing = await Promise.all([
      post('booking-reserveBookingSlot', first, slots[0]),
      post('booking-reserveBookingSlot', second, slots[0]),
    ]);
    assert.deepEqual(competing.map((result) => result.status).sort(), [200, 409], JSON.stringify(competing));
    const winner = competing[0].status === 200 ? first : second;
    const reservedId = competing.find((result) => result.status === 200).body.id;
    const concurrentBookings = await Promise.all([
      post('booking-newBooking', winner, bookingBody(winner, slots[0], reservedId)),
      post('booking-newBooking', winner, bookingBody(winner, slots[0], reservedId)),
    ]);
    assert.deepEqual(concurrentBookings.map((result) => result.status).sort(), [200, 400], JSON.stringify(concurrentBookings));
    const created = concurrentBookings.find((result) => result.status === 200).body;
    const reservation = await firestore.collection('bookingReservations').doc(reservedId).get();
    assert.equal(reservation.data().status, 'consumed');
    assert.equal(reservation.data().bookingId, created.id);
    assert.equal((await firestore.collection('bookings').where('reservationId', '==', reservedId).get()).size, 1);
    assert.equal((await post('booking-releaseBookingReservation', winner, { id: reservedId })).status, 400);

    const timeText = (period) =>
      `${period.start.hour}:${period.start.minute} - ${period.end.hour}:${period.end.minute}`;
    const reschedule = (date, time = timeText(slots[0].timePeriod)) =>
      post('booking-rescheduleBooking', winner, {
        bookingId: created.id, requestedDate: date, requestedTime: time, confirmed: true,
        expectedBooking: slots[0],
      });
    const originalBooking = (await firestore.collection('bookings').doc(created.id).get()).data();
    assert.equal((await reschedule('2020-01-01')).status, 400);
    assert.equal((await reschedule(slots[2].date, '00:00 - 23:59')).status, 400);
    assert.equal((await reschedule(slots[0].date)).status, 400);
    if (config.body.blockedDays.length) {
      const blocked = new Date('2081-01-01T12:00:00Z');
      while (!config.body.blockedDays.includes(blocked.getUTCDay())) {
        blocked.setUTCDate(blocked.getUTCDate() + 1);
      }
      assert.equal((await reschedule(blocked.toISOString().slice(0, 10))).status, 503);
    }
    assert.deepEqual((await firestore.collection('bookings').doc(created.id).get()).data(), originalBooking);
    const stale = await post('booking-rescheduleBooking', winner, {
      bookingId: created.id, requestedDate: slots[2].date,
      requestedTime: timeText(slots[2].timePeriod), confirmed: true, expectedBooking: slots[1],
    });
    assert.equal(stale.status, 409, JSON.stringify(stale.body));
    assert.deepEqual((await firestore.collection('bookings').doc(created.id).get()).data(), originalBooking);
    assert.equal((await post('booking-rescheduleBooking', winner, {
      bookingId: created.id, requestedDate: slots[2].date,
      requestedTime: timeText(slots[2].timePeriod), confirmed: true,
    })).status, 400);

    const pastBooking = firestore.collection('bookings').doc();
    await pastBooking.create({
      ...originalBooking, date: '2020-01-01', reservationId: `past-${pastBooking.id}`,
    });
    assert.equal((await post('booking-rescheduleBooking', winner, {
      bookingId: pastBooking.id, requestedDate: slots[2].date,
      requestedTime: timeText(slots[2].timePeriod), confirmed: true,
      expectedBooking: { date: '2020-01-01', timePeriod: originalBooking.timePeriod },
    })).status, 400);
    assert.equal((await pastBooking.get()).data().date, '2020-01-01');
    const today = moment().format('YYYY-MM-DD');
    await pastBooking.update({
      date: today,
      timePeriod: { start: { hour: '00', minute: '00' }, end: { hour: '23', minute: '59' } },
    });
    assert.equal((await post('booking-rescheduleBooking', winner, {
      bookingId: pastBooking.id, requestedDate: slots[2].date,
      requestedTime: timeText(slots[2].timePeriod), confirmed: true,
      expectedBooking: {
        date: today, timePeriod: { start: { hour: '00', minute: '00' }, end: { hour: '23', minute: '59' } },
      },
    })).status, 400);
    assert.equal((await pastBooking.get()).data().date, today);

    const lateStart = moment().add(2, 'hours').startOf('minute');
    if (lateStart.hour() === 23 && lateStart.minute() === 59) lateStart.add(1, 'minute');
    const lateEnd = moment.min(lateStart.clone().add(30, 'minutes'), lateStart.clone().endOf('day').startOf('minute'));
    const lateBooking = firestore.collection('bookings').doc();
    const lateData = {
      ...originalBooking,
      date: lateStart.format('YYYY-MM-DD'),
      timePeriod: {
        start: { hour: lateStart.format('HH'), minute: lateStart.format('mm') },
        end: { hour: lateEnd.format('HH'), minute: lateEnd.format('mm') },
      },
      snapshot: { priceOre: 1 },
      trainingProgramId: 'untrusted-test-program',
    };
    await lateBooking.create({ ...lateData, date: slots[2].date, timePeriod: slots[2].timePeriod });
    const earlyPreview = await post('booking-calculateCancellationFee', winner, { bookingId: lateBooking.id });
    assert.equal(earlyPreview.status, 200);
    assert.equal(earlyPreview.body.feeOre, 0);
    await lateBooking.set(lateData);
    for (const [endpoint, body] of [
      ['booking-calculateCancellationFee', { bookingId: lateBooking.id }],
      ['booking-cancelBooking', { bookingId: lateBooking.id, confirmed: true }],
      ['booking-rescheduleBooking', {
        bookingId: lateBooking.id, requestedDate: slots[2].date,
        requestedTime: timeText(slots[2].timePeriod), confirmed: true,
        expectedBooking: { date: lateData.date, timePeriod: lateData.timePeriod },
      }],
    ]) {
      const result = await post(endpoint, winner, body);
      assert.equal(result.status, 400, JSON.stringify(result.body));
      assert.match(JSON.stringify(result.body), /pt@tbfitness\.dk/);
    }
    assert.deepEqual((await lateBooking.get()).data(), lateData);
    assert.equal((await firestore.collection('fees').where('bookingId', '==', lateBooking.id).get()).size, 0);
    assert.equal((await firestore.collection('bookingEvents').where('bookingId', '==', lateBooking.id).get()).size, 0);
    const preview = await post('booking-calculateCancellationFee', winner, { bookingId: created.id });
    assert.equal(preview.status, 200);
    assert.equal(preview.body.feeOre, 0);
    assert.equal(preview.body.bookingDate, originalBooking.date);
    assert.deepEqual(preview.body.bookingTimePeriod, originalBooking.timePeriod);
    const earlyBooking = firestore.collection('bookings').doc();
    const cancelledProgram = firestore.collection('trainingPrograms').doc();
    await cancelledProgram.create({
      customerId: winner.uid, firstBookingId: earlyBooking.id, kind: 'quote-draft-v1',
      status: 'pending', priceStatus: 'proposed',
    });
    await earlyBooking.create({
      ...originalBooking, date: slots[2].date, trainingProgramId: cancelledProgram.id,
    });
    const cancelled = await post('booking-cancelBooking', winner, {
      bookingId: earlyBooking.id, confirmed: true,
    });
    assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));
    assert.equal(cancelled.body.feeOre, 0);
    assert.equal((await earlyBooking.get()).data().status, 'cancelled');
    const cancelledReview = (await cancelledProgram.get()).data();
    assert.equal(cancelledReview.bookingReviewRequired, true);
    assert.equal(cancelledReview.bookingReview.reason, 'first_booking_cancelled');
    assert.equal(cancelledReview.bookingReview.bookingId, earlyBooking.id);
    assert.equal(cancelledReview.bookingReviewHistory.length, 1);
    const confirmedBooking = firestore.collection('bookings').doc();
    const rescheduledProgram = firestore.collection('trainingPrograms').doc();
    await rescheduledProgram.create({
      customerId: winner.uid, firstBookingId: confirmedBooking.id, kind: 'quote-draft-v1',
      status: 'pending', priceStatus: 'proposed',
    });
    await confirmedBooking.create({
      ...originalBooking, email: 'outdated@example.invalid', service: '<script>Test & service</script>',
      trainingProgramId: rescheduledProgram.id,
    });
    const existingMail = await firestore.collection('emulator-mail').where('to', '==', winner.email).get();
    const confirmedChange = {
      bookingId: confirmedBooking.id, requestedDate: slots[2].date,
      requestedTime: timeText(slots[2].timePeriod), confirmed: true, expectedBooking: slots[0],
    };
    const changed = await post('booking-rescheduleBooking', winner, confirmedChange);
    assert.equal(changed.status, 200, JSON.stringify(changed.body));
    assert.equal(changed.body.notificationWarning, undefined);
    const changedData = (await confirmedBooking.get()).data();
    assert.equal(changedData.date, slots[2].date);
    assert.equal(changedData.rescheduleHistory.length, 1);
    const rescheduledReview = (await rescheduledProgram.get()).data();
    assert.equal(rescheduledReview.bookingReviewRequired, true);
    assert.equal(rescheduledReview.bookingReview.reason, 'first_booking_rescheduled');
    assert.equal(rescheduledReview.bookingReview.bookingId, confirmedBooking.id);
    assert.equal(rescheduledReview.bookingReviewHistory.length, 1);
    const messages = await firestore.collection('emulator-mail').where('to', '==', winner.email).get();
    const newMessages = messages.docs.filter((doc) => !existingMail.docs.some((old) => old.id === doc.id));
    assert.equal(newMessages.length, 1);
    assert.equal(newMessages[0].data().subject, 'Din booking er blevet ændret');
    assert.match(newMessages[0].data().html, new RegExp(slots[2].date.split('-').reverse().join('-')));
    assert.ok(newMessages[0].data().html.includes(timeText(slots[2].timePeriod)));
    assert.match(newMessages[0].data().html, /&lt;script&gt;Test &amp; service&lt;\/script&gt;/);
    assert.equal((await firestore.collection('emulator-mail').where('to', '==', 'outdated@example.invalid').get()).size, 0);
    const repeated = await post('booking-rescheduleBooking', winner, {
      ...confirmedChange, requestedDate: slots[3].date,
    });
    assert.equal(repeated.status, 409, JSON.stringify(repeated.body));
    assert.deepEqual((await confirmedBooking.get()).data(), changedData);
    assert.equal((await firestore.collection('emulator-mail').where('to', '==', winner.email).get()).size,
      messages.size);

    const otherReservation = await post('booking-reserveBookingSlot', first, slots[1]);
    assert.equal(otherReservation.status, 200);
    assert.equal((await post('booking-newBooking', second,
      bookingBody(second, slots[1], otherReservation.body.id))).status, 400);
    assert.equal((await post('booking-newBooking', first,
      bookingBody(first, slots[2], otherReservation.body.id))).status, 400);
    const availability = await request(`${functionsUrl}/booking-getAvailability`);
    const otherPeriod = availability.body.timePeriods.find((period) =>
      !periodsOverlap(period, slots[1].timePeriod) &&
      !isDateBlocked(slots[1].date, period, availability.body.dateBlocks));
    assert.ok(otherPeriod, 'A second time period is required for this test');
    assert.equal((await post('booking-newBooking', first,
      bookingBody(first, { ...slots[1], timePeriod: otherPeriod }, otherReservation.body.id))).status, 400);
    assert.equal((await post('booking-newBooking', first, bookingBody(first, slots[2], ''))).status, 400);
    assert.equal((await firestore.collection('bookingReservations').doc(otherReservation.body.id).get())
      .data().status, 'active');

    const expired = await post('booking-reserveBookingSlot', first, slots[3]);
    assert.equal(expired.status, 200);
    const expiredRef = firestore.collection('bookingReservations').doc(expired.body.id);
    await expiredRef.update({ expiresAt: '2020-01-01T00:00:00.000Z' });
    assert.equal((await post('booking-newBooking', first,
      bookingBody(first, slots[3], expired.body.id))).status, 400);
    await expiredRef.update({ expiresAt: 'not-a-date' });
    assert.notEqual((await post('booking-newBooking', first,
      bookingBody(first, slots[3], expired.body.id))).status, 200);
    await expiredRef.update({
      expiresAt: new Date(Date.now() + 60000).toISOString(),
      startTime: 'not-a-time',
    });
    assert.notEqual((await post('booking-newBooking', first,
      bookingBody(first, slots[3], expired.body.id))).status, 200);

    const racing = await post('booking-reserveBookingSlot', first, slots[4]);
    assert.equal(racing.status, 200);
    const [createResult, releaseResult] = await Promise.all([
      post('booking-newBooking', first, bookingBody(first, slots[4], racing.body.id)),
      post('booking-releaseBookingReservation', first, { id: racing.body.id }),
    ]);
    const raceReservation = await firestore.collection('bookingReservations').doc(racing.body.id).get();
    const raceBookings = await firestore.collection('bookings').where('reservationId', '==', racing.body.id).get();
    if (createResult.status === 200) {
      assert.equal(releaseResult.status, 400);
      assert.equal(raceReservation.data().status, 'consumed');
      assert.equal(raceBookings.size, 1);
    } else {
      assert.equal(releaseResult.status, 200);
      assert.equal(raceReservation.data().status, 'released');
      assert.equal(raceBookings.size, 0);
    }

    const protectedReservation = await post('booking-reserveBookingSlot', first, slots[5]);
    assert.equal(protectedReservation.status, 200);
    assert.equal((await post('booking-reserveBookingSlot', second, slots[5])).status, 409);
    const { start, end } = slots[5].timePeriod;
    const minutes = (time) => Number(time.hour) * 60 + Number(time.minute);
    assert.equal((await post('admin-createCalendarBooking', admin, {
      uid: second.uid, date: slots[5].date, start: `${start.hour}:${start.minute}`,
      durationMinutes: minutes(end) - minutes(start), serviceId,
    })).status, 409);
    assert.equal((await post('booking-rescheduleBooking', winner, {
      bookingId: created.id, requestedDate: slots[5].date,
      requestedTime: `${start.hour}:${start.minute} - ${end.hour}:${end.minute}`, confirmed: true,
      expectedBooking: slots[0],
    })).status, 409);
    assert.equal((await post('admin-rescheduleCalendarBooking', admin, {
      id: created.id, expected: slots[0], ...slots[5],
    })).status, 409);

    await testMailFailure(first, slots[6], slots[10]);
    const [reservationRace, rescheduleRace] = await Promise.all([
      post('booking-reserveBookingSlot', first, slots[7]),
      post('booking-rescheduleBooking', winner, {
        bookingId: created.id, requestedDate: slots[7].date,
        requestedTime: `${slots[7].timePeriod.start.hour}:${slots[7].timePeriod.start.minute} - ` +
          `${slots[7].timePeriod.end.hour}:${slots[7].timePeriod.end.minute}`,
        confirmed: true,
        expectedBooking: slots[0],
      }),
    ]);
    assert.deepEqual([reservationRace.status, rescheduleRace.status].sort(), [200, 409],
      JSON.stringify([reservationRace, rescheduleRace]));
    const afterCustomerRace = (await firestore.collection('bookings').doc(created.id).get()).data();
    assert.equal(afterCustomerRace.date === slots[7].date, rescheduleRace.status === 200);
    if (reservationRace.status === 200) {
      assert.equal((await firestore.collection('bookingReservations').doc(reservationRace.body.id).get())
        .data().status, 'active');
    }
    const [adminReservationRace, adminCreateRace] = await Promise.all([
      post('booking-reserveBookingSlot', first, slots[8]),
      post('admin-createCalendarBooking', admin, {
        uid: second.uid,
        date: slots[8].date,
        start: `${slots[8].timePeriod.start.hour}:${slots[8].timePeriod.start.minute}`,
        durationMinutes: minutes(slots[8].timePeriod.end) - minutes(slots[8].timePeriod.start),
        serviceId,
      }),
    ]);
    assert.deepEqual([adminReservationRace.status, adminCreateRace.status].sort(), [200, 409],
      JSON.stringify([adminReservationRace, adminCreateRace]));

    const previous = { date: afterCustomerRace.date, timePeriod: afterCustomerRace.timePeriod };
    const [adminRescheduleReservation, adminReschedule] = await Promise.all([
      post('booking-reserveBookingSlot', first, slots[9]),
      post('admin-rescheduleCalendarBooking', admin, {
        id: created.id, expected: previous, ...slots[9],
      }),
    ]);
    assert.deepEqual([adminRescheduleReservation.status, adminReschedule.status].sort(), [200, 409],
      JSON.stringify([adminRescheduleReservation, adminReschedule]));
    const afterAdminRace = (await firestore.collection('bookings').doc(created.id).get()).data();
    assert.equal(afterAdminRace.date === slots[9].date, adminReschedule.status === 200);
    if (adminRescheduleReservation.status === 200) {
      assert.equal((await firestore.collection('bookingReservations').doc(adminRescheduleReservation.body.id).get())
        .data().status, 'active');
    }
    console.log('Reservation ownership, expiry, races, conflicts and mail failure checks passed.');
  } finally {
    for (const client of clients) {
      for (const [collection, field] of [
        ['bookings', 'uid'], ['bookingReservations', 'customerId'], ['bookingEvents', 'uid'],
      ]) {
        const docs = await firestore.collection(collection).where(field, '==', client.uid).get();
        await Promise.all(docs.docs.map((doc) => doc.ref.delete()));
      }
      await firestore.collection('users').doc(client.uid).delete();
      await getAuth().deleteUser(client.uid);
      const programs = await firestore.collection('trainingPrograms').where('customerId', '==', client.uid).get();
      await Promise.all(programs.docs.map((doc) => doc.ref.delete()));
    }
    const messages = await firestore.collection('emulator-mail').get();
    await Promise.all(messages.docs.filter((doc) =>
      String(doc.data().html).includes(marker) || clients.some((client) => doc.data().to === client.email))
      .map((doc) => doc.ref.delete()));
    await firestore.collection('services').doc(serviceId).delete();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
