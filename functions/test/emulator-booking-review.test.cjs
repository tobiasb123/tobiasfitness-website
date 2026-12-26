const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');

const firestoreHost = process.env.BOOKING_TEST_FIRESTORE_HOST || '127.0.0.1:18080';
const authHost = process.env.BOOKING_TEST_AUTH_HOST || '127.0.0.1:19099';
if (process.env.BOOKING_REVIEW_TEST !== '1' ||
    !/^127\.0\.0\.1:\d+$/.test(firestoreHost) || !/^127\.0\.0\.1:\d+$/.test(authHost)) {
  throw new Error('Booking review tests require explicit opt-in and local Auth and Firestore emulators.');
}
process.env.GCLOUD_PROJECT = 'demo-tbfitness';
process.env.FIRESTORE_EMULATOR_HOST = firestoreHost;
process.env.FIREBASE_AUTH_EMULATOR_HOST = authHost;
const app = initializeApp({ projectId: 'demo-tbfitness' });
const auth = getAuth(app);
const db = getFirestore(app);
const build = process.env.BOOKING_TEST_BUILD;
if (!build || !path.isAbsolute(build)) throw new Error('BOOKING_TEST_BUILD must be an absolute path.');
const mail = require(path.join(build, 'functions', 'src', 'modules', 'mail', 'common', 'mail.common'));
mail.sendMail = async () => {};
const { cancelBooking, rescheduleBooking } = require(path.join(build, 'functions', 'src', 'modules', 'booking', 'booking'));

after(async () => deleteApp(app));

test('marks only linked pending programs for review when their first booking changes', async () => {
  const server = express().use(express.json())
    .post('/cancel', cancelBooking)
    .post('/reschedule', rescheduleBooking)
    .listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const email = `review-${crypto.randomUUID()}@example.invalid`;
  const password = 'fictitious-test-password';
  const createdBookings = [];
  const createdPrograms = [];
  let userId;
  try {
    const user = await auth.createUser({ email, password });
    userId = user.uid;
    await db.collection('users').doc(user.uid).create({ email, admin: false });
    const login = await fetch(
      `http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: true }) },
    );
    assert.equal(login.status, 200);
    const token = (await login.json()).idToken;
    const post = (endpoint, body) => fetch(`${base}/${endpoint}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    const programFor = async (booking, id = db.collection('trainingPrograms').doc()) => {
      createdPrograms.push(id);
      await id.create({
        customerId: user.uid, firstBookingId: booking.id, kind: 'quote-draft-v1',
        status: 'pending', priceStatus: 'proposed',
      });
      await booking.update({ trainingProgramId: id.id });
      return id;
    };
    const period = {
      start: { hour: '09', minute: '00' }, end: { hour: '10', minute: '00' },
    };
    const bookingFor = async (date, status = 'confirmed', programId) => {
      const booking = db.collection('bookings').doc();
      createdBookings.push(booking);
      await booking.create({
        uid: user.uid, date, timePeriod: period, status, firstName: 'Fiktiv', lastName: 'Test',
        service: 'Testtræning', email, phoneNumber: '12345678',
        ...(programId ? { trainingProgramId: programId.id } : {}),
      });
      return booking;
    };
    const futureDates = [];
    for (let offset = 10; futureDates.length < 3; offset++) {
      const date = new Date();
      date.setDate(date.getDate() + offset);
      const value = date.toISOString().slice(0, 10);
      if (date.getDay() !== 3) futureDates.push(value);
    }

    const cancelledBooking = await bookingFor(futureDates[0]);
    const cancelledProgram = await programFor(cancelledBooking);
    const cancelled = await post('cancel', { bookingId: cancelledBooking.id, confirmed: true });
    assert.equal(cancelled.status, 200, await cancelled.text());
    const cancelledReview = (await cancelledProgram.get()).data();
    assert.equal(cancelledReview.status, 'pending');
    assert.equal(cancelledReview.bookingReviewRequired, true);
    assert.equal(cancelledReview.bookingReview.reason, 'first_booking_cancelled');
    assert.equal(cancelledReview.bookingReview.bookingId, cancelledBooking.id);
    assert.equal(cancelledReview.bookingReviewHistory.length, 1);

    const rescheduledBooking = await bookingFor(futureDates[1]);
    const rescheduledProgram = await programFor(rescheduledBooking);
    const requestedTime = '11:00 - 12:00';
    const rescheduled = await post('reschedule', {
      bookingId: rescheduledBooking.id,
      requestedDate: futureDates[2],
      requestedTime,
      expectedBooking: { date: futureDates[1], timePeriod: period },
      confirmed: true,
    });
    assert.equal(rescheduled.status, 200, await rescheduled.text());
    const rescheduledReview = (await rescheduledProgram.get()).data();
    assert.equal(rescheduledReview.status, 'pending');
    assert.equal(rescheduledReview.bookingReviewRequired, true);
    assert.equal(rescheduledReview.bookingReview.reason, 'first_booking_rescheduled');
    assert.equal(rescheduledReview.bookingReview.bookingId, rescheduledBooking.id);
    assert.equal(rescheduledReview.bookingReviewHistory.length, 1);

    const unlinkedBooking = await bookingFor(futureDates[1]);
    const unrelatedProgram = db.collection('trainingPrograms').doc();
    createdPrograms.push(unrelatedProgram);
    await unrelatedProgram.create({
      customerId: user.uid, firstBookingId: 'different-booking', kind: 'quote-draft-v1',
      status: 'pending', priceStatus: 'proposed',
    });
    await unlinkedBooking.update({ trainingProgramId: unrelatedProgram.id });
    const noMatch = await post('cancel', { bookingId: unlinkedBooking.id, confirmed: true });
    assert.equal(noMatch.status, 200, JSON.stringify(await noMatch.json()));
    assert.equal((await unrelatedProgram.get()).data().bookingReviewRequired, undefined);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await Promise.all(createdBookings.map((ref) => ref.delete()));
    await Promise.all(createdPrograms.map((ref) => ref.delete()));
    if (userId) {
      const docs = await db.collection('bookingEvents').where('customerId', '==', userId).get();
      await Promise.all(docs.docs.map((doc) => doc.ref.delete()));
      await db.collection('users').doc(userId).delete();
      await auth.deleteUser(userId);
    }
  }
});
