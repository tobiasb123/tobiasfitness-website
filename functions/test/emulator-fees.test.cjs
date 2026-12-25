const assert = require('node:assert/strict');
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');

const authHost = process.env.BOOKING_TEST_AUTH_HOST || '127.0.0.1:9099';
const firestoreHost = process.env.BOOKING_TEST_FIRESTORE_HOST || '127.0.0.1:8080';
const functionsUrl = process.env.BOOKING_TEST_FUNCTIONS_URL ||
  'http://127.0.0.1:5001/demo-tbfitness/europe-west1';
const projectId = process.env.BOOKING_TEST_PROJECT || 'demo-tbfitness';

process.env.FIREBASE_AUTH_EMULATOR_HOST = authHost;
process.env.FIRESTORE_EMULATOR_HOST = firestoreHost;
initializeApp({ projectId });

const firestore = getFirestore();
const auth = getAuth();
const marker = `FeeTest${Date.now()}`;

async function signUp(label, admin = false) {
  const email = `${marker}-${label}@example.invalid`;
  const response = await fetch(
    `http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'fictitious-test-password', returnSecureToken: true }),
    },
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  await firestore.collection('users').doc(body.localId).set({
    uid: body.localId,
    email,
    firstName: marker,
    lastName: label,
    phoneNumber: '12345678',
    admin,
  });
  return { uid: body.localId, token: body.idToken, email };
}

async function post(endpoint, client, body) {
  const response = await fetch(`${functionsUrl}/${endpoint}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${client.token}`,
    },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

async function get(endpoint, client) {
  const response = await fetch(`${functionsUrl}/${endpoint}`, {
    headers: { Authorization: `Bearer ${client.token}` },
  });
  return { status: response.status, body: await response.json() };
}

async function main() {
  const client = await signUp('client');
  const admin = await signUp('admin', true);
  const bookingRef = firestore.collection('bookings').doc();
  await bookingRef.set({
    uid: client.uid,
    date: '2099-01-10',
    timePeriod: { start: { hour: '09', minute: '00' }, end: { hour: '10', minute: '00' } },
    status: 'confirmed',
  });
  const programRef = firestore.collection('training-programs').doc();
  await programRef.set({
    assignedToUid: client.uid,
    status: 'active',
  });

  const customerCreated = await post('fees-createFee', client, {
    customerId: client.uid,
    bookingId: bookingRef.id,
    trainingProgramId: programRef.id,
    type: 'cancellation',
    originalSessionPriceOre: 60000,
    percentage: 50,
    reason: 'Afbud mindre end 24 timer før',
  });
  assert.equal(customerCreated.status, 403);

  const created = await post('fees-createFee', admin, {
    customerId: client.uid,
    bookingId: bookingRef.id,
    trainingProgramId: programRef.id,
    type: 'cancellation',
    originalSessionPriceOre: 60000,
    percentage: 50,
    reason: 'Afbud mindre end 24 timer før',
  });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  assert.equal(created.body.amountOre, 30000);

  const duplicate = await post('fees-createFee', admin, {
    customerId: client.uid,
    bookingId: bookingRef.id,
    trainingProgramId: programRef.id,
    type: 'no_show',
    originalSessionPriceOre: 60000,
    percentage: 50,
    reason: 'Ingen fremmøde',
  });
  assert.equal(duplicate.status, 409);

  const myFees = await get('fees-getMyFees', client);
  assert.equal(myFees.status, 200);
  assert.equal(myFees.body.length, 1);
  assert.equal(myFees.body[0].amountOre, 30000);

  const payment = await post('fees-createPayment', admin, {
    customerId: client.uid,
    trainingProgramId: programRef.id,
    period: '2099-01',
    baseAmountOre: 240000,
  });
  assert.equal(payment.status, 200, JSON.stringify(payment.body));

  const attached = await post('fees-attachFeesToPayment', admin, {
    paymentId: payment.body.id,
    feeIds: [created.body.id],
  });
  assert.equal(attached.status, 200, JSON.stringify(attached.body));

  const paid = await post('fees-markPaymentPaid', admin, {
    paymentId: payment.body.id,
    paidAmountOre: 270000,
    paymentReference: 'manual-test',
  });
  assert.equal(paid.status, 200, JSON.stringify(paid.body));
  assert.equal(paid.body.status, 'paid');

  const myPayments = await get('fees-getMyPayments', client);
  assert.equal(myPayments.status, 200);
  assert.equal(myPayments.body.length, 1);
  assert.equal(myPayments.body[0].status, 'paid');
  assert.equal(myPayments.body[0].totalAmountOre, 270000);
  const paidFee = await firestore.collection('fees').doc(created.body.id).get();
  assert.equal(paidFee.data().status, 'paid');
  assert.equal(paidFee.data().nextPaymentId, payment.body.id);

  const waived = await post('fees-waiveFee', admin, {
    feeId: created.body.id,
    reason: 'Teknisk test af frafald',
  });
  assert.equal(waived.status, 400);

  console.log('Fee creation, duplicate protection, attachment and payment checks passed.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  const users = await firestore.collection('users').get();
  await Promise.all(users.docs
    .filter((doc) => String(doc.id).includes(marker) || String(doc.data().email).includes(marker))
    .map((doc) => doc.ref.delete()));
  for (const collection of ['bookings', 'training-programs', 'fees', 'feeEvents', 'payments']) {
    const snapshot = await firestore.collection(collection).get();
    await Promise.all(snapshot.docs
      .filter((doc) => String(doc.id).includes(marker) ||
        String(doc.data().customerId).startsWith(marker) ||
        String(doc.data().uid).startsWith(marker) ||
        String(doc.data().assignedToUid).startsWith(marker))
      .map((doc) => doc.ref.delete()));
  }
  for (const label of ['client', 'admin']) {
    try {
      const user = (await auth.listUsers()).users.find((item) => item.email?.includes(`${marker}-${label}`));
      if (user) await auth.deleteUser(user.uid);
    } catch {}
  }
});
