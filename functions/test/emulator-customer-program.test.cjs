const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');

if (process.env.CUSTOMER_PROGRAM_TEST !== '1' ||
    process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:18080' ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:19099') {
  throw new Error('Customer program tests require isolated emulators on ports 18080 and 19099.');
}
process.env.GCLOUD_PROJECT = 'demo-tbfitness';
const app = initializeApp({ projectId: 'demo-tbfitness' });
const auth = getAuth(app);
const db = getFirestore(app);
const build = process.env.BOOKING_TEST_BUILD || path.resolve(__dirname, '..', 'lib');
if (!path.isAbsolute(build)) throw new Error('BOOKING_TEST_BUILD must be an absolute path.');
const { calculateProgramPrice } = require(path.join(build, 'models/booking/program-price'));
const handlers = require(path.join(build, 'functions/src/modules/customer-programs/customer-programs'));

test('creates an idempotent pending program only for a matching quote and booking', async () => {
  const server = express().use(express.json())
    .use('/create', handlers.createPendingProgram)
    .use('/list', handlers.getPendingPrograms)
    .listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const password = 'fictitious-test-password';
  async function createUser(admin) {
    const email = `program-${crypto.randomUUID()}@example.invalid`;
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
    const other = await createUser(false);
    const service = db.collection('services').doc();
    await service.create({ title: 'Testtræning', time: '60 min.', active: true });
    const quote = db.collection('programPriceQuotes').doc();
    await quote.create({ ...calculateProgramPrice(3, 2, 1250), customerId: customer.uid, status: 'draft' });
    const booking = db.collection('bookings').doc();
    await booking.create({
      uid: customer.uid, status: 'confirmed', service: 'Testtræning', serviceId: service.id,
      programSelection: { months: 3, sessionsPerWeek: 2 },
    });
    const otherBooking = db.collection('bookings').doc();
    await otherBooking.create({
      uid: other.uid, status: 'confirmed', service: 'Testtræning', serviceId: service.id,
      programSelection: { months: 3, sessionsPerWeek: 2 },
    });
    const post = (token, bookingId, quoteId = quote.id) => fetch(`${base}/create`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ quoteId, bookingId }),
    });
    assert.equal((await post(customer.token, booking.id)).status, 403);
    const deniedList = await fetch(`${base}/list`, {
      headers: { Authorization: `Bearer ${customer.token}` },
    });
    assert.equal(deniedList.status, 403);
    assert.notEqual((await post(admin.token, otherBooking.id)).status, 200);
    await booking.update({ programSelection: { months: 3, sessionsPerWeek: 1 } });
    assert.notEqual((await post(admin.token, booking.id)).status, 200);
    await booking.update({ programSelection: { months: 3, sessionsPerWeek: 2 } });
    await service.update({ active: false });
    assert.notEqual((await post(admin.token, booking.id)).status, 200);
    await service.update({ active: true });
    await booking.update({ service: 'En anden ydelse' });
    assert.notEqual((await post(admin.token, booking.id)).status, 200);
    await booking.update({ service: 'Testtræning' });
    const brokenQuote = db.collection('programPriceQuotes').doc();
    await brokenQuote.create({
      ...calculateProgramPrice(3, 2, 1250), customerId: customer.uid, status: 'draft',
      totalPriceOre: 1,
    });
    assert.notEqual((await post(admin.token, booking.id, brokenQuote.id)).status, 200);
    assert.equal((await booking.get()).data().trainingProgramId, undefined);
    const responses = await Promise.all([post(admin.token, booking.id), post(admin.token, booking.id)]);
    assert.deepEqual(responses.map((response) => response.status), [200, 200]);
    const [first, second] = await Promise.all(responses.map((response) => response.json()));
    assert.equal(first.id, second.id);
    assert.equal(first.status, 'pending');
    assert.equal(first.priceStatus, 'proposed');
    assert.equal(first.priceSnapshot.totalPriceOre, 945000);
    assert.equal(first.priceSnapshot.lengthDiscountBasisPoints, 1000);
    assert.equal((await quote.get()).data().trainingProgramId, first.id);
    assert.equal((await booking.get()).data().trainingProgramId, first.id);
    assert.equal((await db.collection('trainingPrograms').get()).size, 1);
    assert.equal((await db.collection('payments').get()).size, 0);
    assert.equal((await db.collection('fees').get()).size, 0);
    assert.notEqual((await post(admin.token, otherBooking.id)).status, 200);
    const anotherQuote = db.collection('programPriceQuotes').doc();
    await anotherQuote.create({ ...calculateProgramPrice(3, 2, 1250), customerId: customer.uid, status: 'draft' });
    assert.notEqual((await post(admin.token, booking.id, anotherQuote.id)).status, 200);
    assert.equal((await anotherQuote.get()).data().trainingProgramId, undefined);
    const list = await fetch(`${base}/list`, { headers: { Authorization: `Bearer ${admin.token}` } });
    assert.equal(list.status, 200);
    assert.ok((await list.json()).some((program) => program.id === first.id));
    const legacyQuote = db.collection('programPriceQuotes').doc();
    await legacyQuote.create({
      customerId: customer.uid, status: 'draft', months: 3, sessions: 24,
      basePriceOre: 600000, discountBasisPoints: 0, discountOre: 0,
      totalPriceOre: 600000, hourlyPriceOre: 25000, monthlyPaymentsOre: [200000, 200000, 200000],
    });
    const legacyBooking = db.collection('bookings').doc();
    await legacyBooking.create({
      uid: customer.uid, status: 'confirmed', service: 'Testtræning', serviceId: service.id,
      programSelection: { months: 3, sessionsPerWeek: 2 },
    });
    const legacyResponse = await post(admin.token, legacyBooking.id, legacyQuote.id);
    assert.equal(legacyResponse.status, 200);
    const legacyProgram = await legacyResponse.json();
    assert.equal(legacyProgram.priceSnapshot.totalPriceOre, 600000);
    assert.equal(legacyProgram.priceSnapshot.sessionsPerWeek, 2);

    const firestoreUrl = `http://127.0.0.1:18080/v1/projects/demo-tbfitness/databases/(default)/documents/trainingPrograms/${first.id}`;
    const requestDocument = (token, method = 'GET') => fetch(firestoreUrl, {
      method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(method === 'PATCH' ? { body: JSON.stringify({ fields: { status: { stringValue: 'active' } } }) } : {}),
    });
    assert.equal((await requestDocument(customer.token)).status, 200);
    assert.equal((await requestDocument(admin.token)).status, 200);
    assert.equal((await requestDocument(other.token)).status, 403);
    assert.equal((await requestDocument(customer.token, 'PATCH')).status, 403);
    assert.equal((await requestDocument(admin.token, 'PATCH')).status, 403);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

after(async () => deleteApp(app));
