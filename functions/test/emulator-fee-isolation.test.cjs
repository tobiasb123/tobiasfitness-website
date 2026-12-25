const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');

if (process.env.FEE_ISOLATION_TEST !== '1' ||
    process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:18080' ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:19099') {
  throw new Error('Fee isolation tests require isolated emulators on ports 18080 and 19099.');
}
process.env.GCLOUD_PROJECT = 'demo-tbfitness';
const app = initializeApp({ projectId: 'demo-tbfitness' });
const auth = getAuth(app);
const db = getFirestore(app);
const build = process.env.BOOKING_TEST_BUILD;
if (!build || !path.isAbsolute(build)) throw new Error('BOOKING_TEST_BUILD must be an absolute path.');
const { requireFeeDemoEnvironment } = require(path.join(build, 'functions', 'src', 'modules', 'fees', 'fee-demo-environment'));
const handlers = require(path.join(build, 'functions', 'src', 'modules', 'fees', 'fees'));

after(async () => deleteApp(app));

test('requires a demo project and local Auth and Firestore emulators', () => {
  const valid = {
    FUNCTIONS_EMULATOR: 'true', GCLOUD_PROJECT: 'demo-tbfitness',
    FIRESTORE_EMULATOR_HOST: '127.0.0.1:18080', FIREBASE_AUTH_EMULATOR_HOST: 'localhost:19099',
  };
  assert.doesNotThrow(() => requireFeeDemoEnvironment(valid));
  for (const change of [
    { FUNCTIONS_EMULATOR: undefined }, { FUNCTIONS_EMULATOR: 'false' },
    { GCLOUD_PROJECT: 'production' }, { FIRESTORE_EMULATOR_HOST: undefined },
    { FIRESTORE_EMULATOR_HOST: 'example.com:8080' }, { FIRESTORE_EMULATOR_HOST: '127.0.0.1:0' },
    { FIRESTORE_EMULATOR_HOST: 'localhost:65536' }, { FIREBASE_AUTH_EMULATOR_HOST: undefined },
    { FIREBASE_AUTH_EMULATOR_HOST: 'example.com:9099' },
  ]) {
    assert.throws(() => requireFeeDemoEnvironment({ ...valid, ...change }), { code: 'failed-precondition' });
  }
});

test('blocks every demo mutation outside emulator mode but preserves read access and local demo behavior', async () => {
  const server = express().use(express.json())
    .use('/create-fee', handlers.createFee)
    .use('/waive-fee', handlers.waiveFee)
    .use('/create-payment', handlers.createPayment)
    .use('/attach', handlers.attachFeesToPayment)
    .use('/paid', handlers.markPaymentPaid)
    .use('/fees', handlers.getFees)
    .use('/payments', handlers.getPayments)
    .listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const email = `fees-${crypto.randomUUID()}@example.invalid`;
  const password = 'fictitious-test-password';
  try {
    const admin = await auth.createUser({ email, password });
    await db.collection('users').doc(admin.uid).create({ email, admin: true });
    const login = await fetch(
      'http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key',
      { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: true }) },
    );
    assert.equal(login.status, 200);
    const token = (await login.json()).idToken;
    const request = (endpoint, body) => fetch(`${base}/${endpoint}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });

    const customerId = 'test-customer';
    const booking = db.collection('bookings').doc();
    const program = db.collection('training-programs').doc();
    await booking.create({ uid: customerId });
    await program.create({ assignedToUid: customerId });
    const fee = db.collection('fees').doc();
    const payment = db.collection('payments').doc();
    const initialFee = { customerId, bookingId: 'other-booking', trainingProgramId: program.id, amountOre: 10000, status: 'pending' };
    const initialPayment = {
      customerId, trainingProgramId: program.id, baseAmountOre: 20000, feeAmountOre: 0,
      adjustmentOre: 0, totalAmountOre: 20000, paidAmountOre: 0, status: 'pending',
    };
    await fee.create(initialFee);
    await payment.create(initialPayment);
    const mutations = [
      ['create-fee', { customerId, bookingId: booking.id, trainingProgramId: program.id,
        type: 'cancellation', originalSessionPriceOre: 20000, percentage: 50, reason: 'Test' }],
      ['waive-fee', { feeId: fee.id, reason: 'Test' }],
      ['create-payment', { customerId, trainingProgramId: program.id, period: '2099-01', baseAmountOre: 20000 }],
      ['attach', { paymentId: payment.id, feeIds: [fee.id] }],
      ['paid', { paymentId: payment.id, paidAmountOre: 20000 }],
    ];

    delete process.env.FUNCTIONS_EMULATOR;
    for (const [endpoint, body] of mutations) {
      const response = await request(endpoint, body);
      assert.equal(response.status, 400, endpoint);
      assert.equal((await response.json()).error, 'failed-precondition', endpoint);
    }
    assert.equal((await request('fees')).status, 200);
    assert.equal((await request('payments')).status, 200);
    assert.deepEqual((await fee.get()).data(), initialFee);
    assert.deepEqual((await payment.get()).data(), initialPayment);
    assert.equal((await db.collection('fees').get()).size, 1);
    assert.equal((await db.collection('payments').get()).size, 1);
    assert.equal((await db.collection('feeEvents').get()).size, 0);

    process.env.FUNCTIONS_EMULATOR = 'true';
    const createdFee = await request(...mutations[0]);
    assert.equal(createdFee.status, 200);
    const createdFeeId = (await createdFee.json()).id;
    const createdPayment = await request(...mutations[2]);
    assert.equal(createdPayment.status, 200);
    const createdPaymentId = (await createdPayment.json()).id;
    assert.equal((await request('attach', { paymentId: createdPaymentId, feeIds: [createdFeeId] })).status, 200);
    assert.equal((await request('paid', { paymentId: createdPaymentId, paidAmountOre: 30000 })).status, 200);
    assert.equal((await db.collection('fees').doc(createdFeeId).get()).data().status, 'paid');
    assert.equal((await request(...mutations[1])).status, 200);
    assert.equal((await fee.get()).data().status, 'waived');
  } finally {
    delete process.env.FUNCTIONS_EMULATOR;
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
