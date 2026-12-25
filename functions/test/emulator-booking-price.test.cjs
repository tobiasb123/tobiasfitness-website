const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');

if (process.env.BOOKING_PRICE_TEST !== '1' ||
    process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:18080' ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:19099') {
  throw new Error('Booking price tests require the isolated demo emulators on ports 18080 and 19099.');
}
process.env.GCLOUD_PROJECT = 'demo-tbfitness';
const app = initializeApp({ projectId: 'demo-tbfitness' });
const auth = getAuth(app);
const db = getFirestore(app);
const build = process.env.BOOKING_TEST_BUILD || path.resolve(__dirname, '..', 'lib');
if (!path.isAbsolute(build)) throw new Error('BOOKING_TEST_BUILD must be an absolute path.');
const { isDateBlocked } = require(path.join(build, 'models/booking/booking-availability'));
const mail = require(path.join(build, 'functions/src/modules/mail/common/mail.common'));
mail.sendMail = async () => {};
const booking = require(path.join(build, 'functions/src/modules/booking/booking'));
const pricing = require(path.join(build, 'functions/src/modules/pricing/pricing'));

test('only an administrator can save a flexible individually discounted draft', async () => {
  const server = express().use(express.json()).use('/quote', pricing.createQuote).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const password = 'fictitious-test-password';
  async function createUser(admin) {
    const email = `quote-${crypto.randomUUID()}@example.invalid`;
    const user = await auth.createUser({ email, password });
    await db.collection('users').doc(user.uid).create({ email, admin });
    const response = await fetch(
      'http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key',
      { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: true }) },
    );
    assert.equal(response.status, 200);
    return { uid: user.uid, token: (await response.json()).idToken };
  }
  try {
    const admin = await createUser(true);
    const customer = await createUser(false);
    const input = {
      customerId: customer.uid, months: 3, sessionsPerWeek: 2, discountBasisPoints: 1250,
      totalPriceOre: 1,
    };
    const post = (token) => fetch(`http://127.0.0.1:${server.address().port}/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(input),
    });
    assert.equal((await post(customer.token)).status, 403);
    const response = await post(admin.token);
    assert.equal(response.status, 200);
    const quote = await response.json();
    assert.equal(quote.totalPriceOre, 945000);
    assert.equal(quote.status, 'draft');
    assert.equal((await db.collection('programPriceQuotes').doc(quote.id).get()).data().createdBy, admin.uid);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test('booking validates preferences and stores only the server-calculated estimate', async () => {
  const server = express()
    .use(express.json())
    .use('/availability', booking.getAvailability)
    .use('/reserve', booking.reserveBookingSlot)
    .use('/book', booking.newBooking)
    .listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const email = `price-${crypto.randomUUID()}@example.invalid`;
  const password = 'fictitious-test-password';
  try {
    const user = await auth.createUser({ email, password });
    await db.collection('users').doc(user.uid).create({
      firstName: 'Test', lastName: 'Kunde', phoneNumber: '12345678', email,
    });
    const service = db.collection('services').doc();
    await service.create({ title: 'Testtræning', time: '60 min.', active: true });
    const signIn = await fetch(
      'http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key',
      { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: true }) },
    );
    assert.equal(signIn.status, 200);
    const token = (await signIn.json()).idToken;
    const availability = await (await fetch(`${base}/availability`)).json();
    const slots = [];
    for (let day = 0; day < 365 && slots.length < 2; day++) {
      const date = new Date(Date.UTC(2090, 0, day + 1, 12));
      const dateString = date.toISOString().slice(0, 10);
      if (availability.blockedDays.includes(date.getUTCDay())) continue;
      const timePeriod = availability.timePeriods.find((period) =>
        !isDateBlocked(dateString, period, availability.dateBlocks));
      if (timePeriod) slots.push({ date: dateString, timePeriod });
    }
    assert.equal(slots.length, 2);
    const slot = slots[0];
    const post = (url, body) => fetch(`${base}${url}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    const reserved = await post('/reserve', slot);
    assert.equal(reserved.status, 200);
    const reservationId = (await reserved.json()).id;
    const input = {
      ...slot, service: 'Testtræning', serviceId: service.id, reservationId,
      programSelection: { months: 3, sessionsPerWeek: 2 },
      expectedPriceOre: 1080000,
      priceEstimate: { totalPriceOre: 1 },
    };
    assert.notEqual((await post('/book', { ...input, expectedPriceOre: 1 })).status, 200);
    assert.notEqual((await post('/book', {
      ...input, programSelection: { months: 3, sessionsPerWeek: 5 },
    })).status, 200);
    assert.notEqual((await post('/book', {
      ...input, service: 'Særligt møde', serviceDescription: 'Test',
    })).status, 200);
    assert.equal((await db.collection('bookingReservations').doc(reservationId).get()).data().status, 'active');
    const response = await post('/book', input);
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.priceEstimate.totalPriceOre, 1080000);
    assert.equal(result.priceEstimate.sessions, 24);
    assert.equal(result.priceEstimate.discountBasisPoints, 0);
    assert.equal(result.expectedPriceOre, undefined);
    const saved = (await db.collection('bookings').doc(result.id).get()).data();
    assert.equal(saved.priceEstimate.totalPriceOre, 1080000);
    assert.deepEqual(saved.programSelection, { months: 3, sessionsPerWeek: 2 });
    const secondReservation = await post('/reserve', slots[1]);
    assert.equal(secondReservation.status, 200);
    const legacy = await post('/book', {
      ...slots[1], service: 'Testtræning', reservationId: (await secondReservation.json()).id,
      priceEstimate: { totalPriceOre: 1 },
    });
    assert.equal(legacy.status, 200);
    assert.equal((await legacy.json()).priceEstimate, undefined);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

after(async () => deleteApp(app));
