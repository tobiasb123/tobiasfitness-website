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
const contracts = require(path.join(build, 'functions/src/modules/contracts/contracts'));

test('creates an idempotent pending program only for a matching quote and booking', async () => {
  const server = express().use(express.json())
    .use('/create', handlers.createPendingProgram)
    .use('/list', handlers.getPendingPrograms)
    .use('/my-programs', handlers.getMyPendingPrograms)
    .use('/contract', contracts.createProgramContractDraft)
    .use('/my-contracts', contracts.getMyContracts)
    .use('/sign', contracts.signContract)
    .listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const password = 'fictitious-test-password';
  async function createUser(admin) {
    const email = `program-${crypto.randomUUID()}@example.invalid`;
    const user = await auth.createUser({ email, password });
    await db.collection('users').doc(user.uid).create({ email, admin, firstName: 'Fiktiv', lastName: 'Test' });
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
    const createContract = (token, input) => fetch(`${base}/contract`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(input),
    });
    const contractInput = {
      trainingProgramId: first.id, startDate: '2030-01-01', endDate: '2030-03-31', totalPriceOre: 1,
    };
    assert.equal((await createContract(customer.token, contractInput)).status, 403);
    assert.notEqual((await createContract(admin.token, { ...contractInput, startDate: '2030-02-30' })).status, 200);
    assert.notEqual((await createContract(admin.token, { ...contractInput, endDate: '2029-12-31' })).status, 200);
    await booking.update({ status: 'cancelled' });
    assert.notEqual((await createContract(admin.token, contractInput)).status, 200);
    await booking.update({ status: 'confirmed' });
    assert.equal((await db.collection('contracts').get()).size, 0);
    const drafts = await Promise.all([createContract(admin.token, contractInput), createContract(admin.token, contractInput)]);
    assert.deepEqual(drafts.map((response) => response.status), [200, 200]);
    const [draft, retry] = await Promise.all(drafts.map((response) => response.json()));
    assert.equal(draft.id, retry.id);
    const savedContract = (await db.collection('contracts').doc(draft.id).get()).data();
    assert.equal(savedContract.status, 'draft');
    assert.equal(savedContract.customerId, customer.uid);
    assert.equal(savedContract.trainingProgramId, first.id);
    assert.equal(savedContract.bookingId, booking.id);
    assert.ok(savedContract.acceptedDocumentText.includes('Samlet pris i øre: 945000'));
    assert.ok(savedContract.acceptedDocumentText.includes('Månedsbeløb i øre: 315000, 315000, 315000'));
    assert.equal((await db.collection('trainingPrograms').doc(first.id).get()).data().contractId, draft.id);
    assert.notEqual((await createContract(admin.token, { ...contractInput, endDate: '2030-04-01' })).status, 200);
    assert.equal((await db.collection('contracts').get()).size, 1);
    const listBeforeRevision = await fetch(`${base}/list`, {
      headers: { Authorization: `Bearer ${admin.token}` },
    });
    const listedProgram = (await listBeforeRevision.json()).find((item) => item.id === first.id);
    assert.deepEqual(listedProgram.contractDraft, { startDate: '2030-01-01', endDate: '2030-03-31' });
    assert.equal(listedProgram.linkedBookingStatus, 'confirmed');
    const revisedInput = { ...contractInput, replacesContractId: draft.id, endDate: '2030-04-01' };
    assert.equal((await createContract(customer.token, revisedInput)).status, 403);
    await booking.update({ status: 'cancelled' });
    assert.notEqual((await createContract(admin.token, revisedInput)).status, 200);
    await booking.update({ status: 'confirmed' });
    await db.collection('contracts').doc(draft.id).update({ status: 'signed' });
    assert.notEqual((await createContract(admin.token, revisedInput)).status, 200);
    await db.collection('contracts').doc(draft.id).update({ status: 'draft' });
    await db.collection('users').doc(customer.uid).update({ firstName: 'Ændret' });
    const revisions = await Promise.all([createContract(admin.token, revisedInput), createContract(admin.token, revisedInput)]);
    assert.deepEqual(revisions.map((response) => response.status), [200, 200]);
    const [revised, revisionRetry] = await Promise.all(revisions.map((response) => response.json()));
    assert.equal(revised.id, revisionRetry.id);
    assert.notEqual(revised.id, draft.id);
    const oldDraft = (await db.collection('contracts').doc(draft.id).get()).data();
    const newDraft = (await db.collection('contracts').doc(revised.id).get()).data();
    assert.equal(oldDraft.status, 'superseded');
    assert.equal(oldDraft.supersededByContractId, revised.id);
    assert.equal(oldDraft.acceptedDocumentText, savedContract.acceptedDocumentText);
    assert.equal(newDraft.status, 'draft');
    assert.equal(newDraft.replacesContractId, draft.id);
    assert.equal(newDraft.endDate, '2030-04-01');
    assert.ok(newDraft.acceptedDocumentText.includes('Fulde navn: Fiktiv Test'));
    assert.ok(newDraft.acceptedDocumentText.includes('Samlet pris i øre: 945000'));
    assert.equal((await db.collection('trainingPrograms').doc(first.id).get()).data().contractId, revised.id);
    assert.notEqual((await createContract(admin.token, { ...revisedInput, endDate: '2030-04-02' })).status, 200);
    assert.equal((await db.collection('contracts').get()).size, 2);
    const myContracts = await fetch(`${base}/my-contracts`, {
      headers: { Authorization: `Bearer ${customer.token}` },
    });
    assert.ok((await myContracts.json()).some((item) => item.id === draft.id));
    const otherContracts = await fetch(`${base}/my-contracts`, {
      headers: { Authorization: `Bearer ${other.token}` },
    });
    assert.equal((await otherContracts.json()).length, 0);
    const sign = await fetch(`${base}/sign`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customer.token}` },
      body: JSON.stringify({ contractId: draft.id, accepted: true }),
    });
    assert.notEqual(sign.status, 200);
    assert.equal((await db.collection('trainingPrograms').doc(first.id).get()).data().status, 'pending');
    assert.equal((await db.collection('payments').get()).size, 0);
    assert.equal((await db.collection('contractSignatures').get()).size, 0);
    const getMyPrograms = (token) => fetch(`${base}/my-programs`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    assert.notEqual((await getMyPrograms()).status, 200);
    const myProgramsResponse = await getMyPrograms(customer.token);
    assert.equal(myProgramsResponse.status, 200);
    const myPrograms = await myProgramsResponse.json();
    assert.equal(myPrograms.customerId, customer.uid);
    assert.deepEqual(myPrograms.programs, [{
      id: first.id, serviceName: 'Testtræning', months: 3, sessionsPerWeek: 2,
      sessions: 24, firstBookingId: booking.id, firstBookingStatus: 'confirmed', contractId: revised.id,
    }]);
    assert.deepEqual((await (await getMyPrograms(other.token)).json()).programs, []);
    assert.deepEqual((await (await getMyPrograms(admin.token)).json()).programs, []);
    const otherProgram = db.collection('trainingPrograms').doc();
    await otherProgram.create({
      customerId: other.uid, kind: 'quote-draft-v1', status: 'pending', priceStatus: 'proposed',
      serviceName: 'Andet forløb', firstBookingId: otherBooking.id, priceSnapshot: first.priceSnapshot,
      quoteId: 'private-quote',
    });
    await otherBooking.update({ trainingProgramId: otherProgram.id });
    const otherPrograms = (await (await getMyPrograms(other.token)).json()).programs;
    assert.deepEqual(otherPrograms, [{
      id: otherProgram.id, serviceName: 'Andet forløb', months: 3, sessionsPerWeek: 2,
      sessions: 24, firstBookingId: otherBooking.id, firstBookingStatus: 'confirmed',
    }]);
    assert.deepEqual((await (await getMyPrograms(customer.token)).json()).programs, myPrograms.programs);
    await booking.update({ status: 'cancelled' });
    assert.equal((await (await getMyPrograms(customer.token)).json()).programs[0].firstBookingStatus, 'cancelled');
    const cancelledList = await fetch(`${base}/list`, { headers: { Authorization: `Bearer ${admin.token}` } });
    assert.equal((await cancelledList.json()).find((item) => item.id === first.id).linkedBookingStatus, 'cancelled');
    await booking.update({ status: 'confirmed' });
    await booking.update({ trainingProgramId: 'different-program' });
    const unlinkedList = await fetch(`${base}/list`, { headers: { Authorization: `Bearer ${admin.token}` } });
    assert.equal((await unlinkedList.json()).find((item) => item.id === first.id).linkedBookingStatus, 'unavailable');
    await booking.update({ trainingProgramId: first.id });
    await otherProgram.update({ status: 'active' });
    assert.deepEqual((await (await getMyPrograms(other.token)).json()).programs, []);
    await db.collection('trainingPrograms').doc(first.id).update({ contractId: 'does-not-exist' });
    assert.notEqual((await getMyPrograms(customer.token)).status, 200);
    await db.collection('trainingPrograms').doc(first.id).update({ contractId: revised.id });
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
