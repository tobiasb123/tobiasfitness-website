const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');
const moment = require('moment-timezone');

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
const programs = require(path.join(build, 'functions/src/modules/customer-programs/customer-programs'));
const contracts = require(path.join(build, 'functions/src/modules/contracts/contracts'));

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
    assert.equal(response.status, 200, await response.clone().text());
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

test('allows morning bookings on the second calendar day regardless of the current time', async () => {
  const server = express().use(express.json())
    .use('/availability', booking.getAvailability)
    .use('/reserve', booking.reserveBookingSlot)
    .use('/book', booking.newBooking)
    .listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const originalNow = moment.now;
  try {
    const email = `calendar-${crypto.randomUUID()}@example.invalid`;
    const password = 'fictitious-test-password';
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
    const token = (await signIn.json()).idToken;
    const availability = await (await fetch(`${base}/availability`)).json();
    const morningPeriods = availability.timePeriods.filter((period) =>
      (period.start.hour === '09' || period.start.hour === '11') && period.start.minute === '00');
    assert.equal(morningPeriods.length, 2);
    const target = moment.tz('2098-01-01 09:00', 'YYYY-MM-DD HH:mm', 'Europe/Copenhagen');
    while (availability.blockedDays.includes(target.day()) ||
      morningPeriods.some((period) => isDateBlocked(target.format('YYYY-MM-DD'), period, availability.dateBlocks))) {
      target.add(1, 'day');
    }
    const simulatedNow = target.clone().subtract(2, 'days').hour(14).valueOf();
    moment.now = () => simulatedNow;
    const post = (url, body) => fetch(`${base}${url}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    const tooEarly = await post('/reserve', {
      date: target.clone().subtract(1, 'day').format('YYYY-MM-DD'), timePeriod: morningPeriods[0],
    });
    assert.equal(tooEarly.status, 400);
    assert.match((await tooEarly.json()).message, /2 dage/);
    for (const timePeriod of morningPeriods) {
      const slot = { date: target.format('YYYY-MM-DD'), timePeriod };
      const reservation = await post('/reserve', slot);
      assert.equal(reservation.status, 200, await reservation.clone().text());
      const response = await post('/book', {
        ...slot, service: 'Testtræning', serviceId: service.id, bookingKind: 'single',
        expectedPriceOre: 50000, reservationId: (await reservation.json()).id,
      });
      assert.equal(response.status, 200, await response.clone().text());
    }
  } finally {
    moment.now = originalNow;
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test('booking validates preferences and stores only the server-calculated estimate', async () => {
  const server = express()
    .use(express.json())
    .use('/availability', booking.getAvailability)
    .use('/reserve', booking.reserveBookingSlot)
    .use('/book', booking.newBooking)
    .use('/approve', programs.approveProgramDraft)
    .use('/revise', programs.reviseProgramDraft)
    .use('/admin-programs', programs.getPendingPrograms)
    .use('/my-contracts', contracts.getMyContracts)
    .use('/contract', contracts.createContract)
    .listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const email = `price-${crypto.randomUUID()}@example.invalid`;
  const password = 'fictitious-test-password';
  try {
    const user = await auth.createUser({ email, password, emailVerified: true });
    await db.collection('users').doc(user.uid).create({
      firstName: 'Test', lastName: 'Kunde', phoneNumber: '12345678', dateOfBirth: '1990-01-01', email,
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
    const adminEmail = `admin-${crypto.randomUUID()}@example.invalid`;
    const admin = await auth.createUser({ email: adminEmail, password });
    await db.collection('users').doc(admin.uid).create({ email: adminEmail, admin: true });
    const adminSignIn = await fetch(
      'http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key',
      { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: adminEmail, password, returnSecureToken: true }) },
    );
    const adminToken = (await adminSignIn.json()).idToken;
    const availability = await (await fetch(`${base}/availability`)).json();
    const slots = [];
    for (let day = 0; day < 365 && slots.length < 2; day++) {
      const date = new Date(Date.UTC(2095, 0, day + 1, 12));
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
      bookingKind: 'program', programStartDate: slot.date,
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
    assert.notEqual((await post('/book', { ...input, programStartDate: 'invalid' })).status, 200);
    assert.notEqual((await post('/book', { ...input, programStartDate: '2096-01-01' })).status, 200);
    assert.equal((await db.collection('bookingReservations').doc(reservationId).get()).data().status, 'active');
    const response = await post('/book', input);
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    assert.equal(result.priceEstimate.totalPriceOre, 1080000);
    assert.equal(result.priceEstimate.sessions, 24);
    assert.equal(result.priceEstimate.discountBasisPoints, 0);
    assert.equal(result.expectedPriceOre, undefined);
    const saved = (await db.collection('bookings').doc(result.id).get()).data();
    assert.equal(saved.priceEstimate.totalPriceOre, 1080000);
    assert.deepEqual(saved.programSelection, { months: 3, sessionsPerWeek: 2 });
    const programRef = db.collection('trainingPrograms').doc(saved.trainingProgramId);
    const program = (await programRef.get()).data();
    const contract = (await db.collection('contracts').doc(program.contractId).get()).data();
    const quote = (await db.collection('programPriceQuotes').doc(program.quoteId).get()).data();
    assert.equal(program.firstBookingId, result.id);
    assert.equal(program.contractId, saved.contractId);
    assert.equal(contract.bookingId, result.id);
    assert.equal(contract.trainingProgramId, programRef.id);
    assert.equal(quote.trainingProgramId, programRef.id);
    assert.equal(quote.totalPriceOre, 1080000);
    assert.equal(contract.status, 'draft');
    assert.notEqual((await post('/book', input)).status, 200);
    assert.equal((await db.collection('trainingPrograms').where('customerId', '==', user.uid).get()).size, 1);
    assert.equal((await db.collection('programPriceQuotes').where('customerId', '==', user.uid).get()).size, 1);
    assert.equal((await db.collection('contracts').where('customerId', '==', user.uid).get()).size, 1);
    const myContracts = async () => (await (await fetch(`${base}/my-contracts`, {
      headers: { Authorization: `Bearer ${token}` },
    })).json());
    assert.equal((await myContracts()).find((item) => item.id === program.contractId).testSigningAvailable, false);
    const adminPost = (url, body, authToken = adminToken) => fetch(`${base}${url}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify(body),
    });
    const approval = { trainingProgramId: programRef.id, contractId: program.contractId };
    assert.equal((await adminPost('/approve', approval, token)).status, 403);
    assert.equal((await adminPost('/approve', approval)).status, 200);
    assert.equal((await myContracts()).find((item) => item.id === program.contractId).testSigningAvailable, true);
    const edit = { ...approval, startDate: slot.date, months: 3, sessionsPerWeek: 2, discountBasisPoints: 1250 };
    assert.equal((await adminPost('/revise', edit, token)).status, 403);
    const revisedResponse = await adminPost('/revise', edit);
    assert.equal(revisedResponse.status, 200, await revisedResponse.clone().text());
    const revisedId = (await revisedResponse.json()).contractId;
    const revised = (await programRef.get()).data();
    assert.equal(revised.contractId, revisedId);
    assert.equal(revised.approvedContractId, undefined);
    assert.equal(revised.priceSnapshot.totalPriceOre, 945000);
    assert.equal((await db.collection('contracts').doc(program.contractId).get()).data().status, 'superseded');
    assert.equal((await db.collection('bookings').doc(result.id).get()).data().contractId, revisedId);
    assert.equal((await adminPost('/approve', approval)).status, 400);
    assert.equal((await myContracts()).find((item) => item.id === revisedId).testSigningAvailable, false);
    const adminList = await fetch(`${base}/admin-programs`, { headers: { Authorization: `Bearer ${adminToken}` } });
    assert.match((await adminList.json()).find((item) => item.id === programRef.id).contractPreview, /Kunde- og forløbsoplysninger/);
    assert.equal((await adminPost('/approve', { ...approval, contractId: revisedId })).status, 200);
    assert.equal((await myContracts()).find((item) => item.id === revisedId).testSigningAvailable, true);
    const secondReservation = await post('/reserve', slots[1]);
    assert.equal(secondReservation.status, 200);
    const single = await post('/book', {
      ...slots[1], service: 'Testtræning', reservationId: (await secondReservation.json()).id,
      serviceId: service.id, bookingKind: 'single', expectedPriceOre: 50000,
      trainingProgramId: 'spoofed', contractId: 'spoofed', priceEstimate: { totalPriceOre: 1 },
    });
    assert.equal(single.status, 200, await single.clone().text());
    const singleBooking = await single.json();
    assert.equal(singleBooking.singlePriceOre, 50000);
    assert.equal(singleBooking.priceEstimate, undefined);
    assert.equal(singleBooking.trainingProgramId, undefined);
    assert.equal(singleBooking.contractId, undefined);
    const standaloneContract = await post('/contract', {
      bookingId: singleBooking.id, startDate: slots[1].date, endDate: slots[1].date,
    });
    assert.notEqual(standaloneContract.status, 200);
    assert.equal((await db.collection('contracts').where('bookingId', '==', singleBooking.id).get()).empty, true);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

after(async () => deleteApp(app));
