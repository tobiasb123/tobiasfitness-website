const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const path = require('node:path');
const express = require('express');
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');

const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
if (process.env.CUSTOMER_PROGRAM_TEST !== '1' || process.env.CONTRACT_TEST_SIGNING !== '1' ||
    !/^127\.0\.0\.1:\d+$/.test(authHost || '') ||
    !/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '') ||
    !/^127\.0\.0\.1:\d+$/.test(process.env.FIREBASE_STORAGE_EMULATOR_HOST || '')) {
  throw new Error('Guardian tests require the isolated local emulator setup.');
}
const app = initializeApp({ projectId: 'demo-tbfitness' });
const auth = getAuth(app);
const db = getFirestore(app);
const build = process.env.BOOKING_TEST_BUILD;
if (!build || !path.isAbsolute(build)) throw new Error('An absolute test build path is required.');
const contracts = require(path.join(build, 'functions/src/modules/contracts/contracts'));
const programs = require(path.join(build, 'functions/src/modules/customer-programs/customer-programs'));
const bookingHandlers = require(path.join(build, 'functions/src/modules/booking/booking'));
const { calculateProgramPrice } = require(path.join(build, 'models/booking/program-price'));

after(() => deleteApp(app));

test('guardian test invitation and signature remain isolated and preserve pending booking', async () => {
  const server = express().use(express.json())
    .use('/invite', contracts.createGuardianInvitation)
    .use('/open', contracts.getGuardianContract)
    .use('/sign', contracts.signGuardianContract)
    .use('/programs', programs.getMyPendingPrograms)
    .use('/revise', contracts.createProgramContractDraft)
    .use('/replace', programs.replaceCancelledProgramBooking)
    .use('/book', bookingHandlers.newBooking)
    .use('/create-program', programs.createPendingProgram)
    .listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const password = 'fictitious-test-password';
  async function createUser(label, verified = true) {
    const email = `${label}-${randomUUID()}@example.invalid`;
    const user = await auth.createUser({ email, password, emailVerified: verified });
    const response = await fetch(`http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    });
    assert.equal(response.status, 200);
    return { uid: user.uid, email, token: (await response.json()).idToken };
  }
  const request = (endpoint, token, body) => fetch(`${base}/${endpoint}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  try {
    const customer = await createUser('minor');
    const guardian = await createUser('guardian');
    const other = await createUser('other');
    const unverified = await createUser('unverified', false);
    const admin = await createUser('admin');
    const dob = `${new Date().getUTCFullYear() - 15}-01-01`;
    await db.collection('users').doc(customer.uid).create({
      firstName: 'Fiktiv', lastName: 'Kunde', dateOfBirth: dob, email: customer.email,
      phoneNumber: '12345678', admin: false,
    });
    await db.collection('users').doc(admin.uid).create({ admin: true });
    const service = db.collection('services').doc();
    await service.create({ title: 'Test', active: true });
    const period = { start: { hour: '09', minute: '00' }, end: { hour: '10', minute: '00' } };
    const reservation = db.collection('bookingReservations').doc();
    await reservation.create({
      customerId: customer.uid, date: '2090-01-02', startTime: '09:00', endTime: '10:00',
      status: 'active', expiresAt: new Date(Date.now() + 60000).toISOString(),
    });
    const price = calculateProgramPrice(3, 2, 0);
    const createdBooking = await request('book', customer.token, {
      date: '2090-01-02', timePeriod: period, service: 'Test', serviceId: service.id,
      programSelection: { months: 3, sessionsPerWeek: 2 }, expectedPriceOre: price.totalPriceOre,
      reservationId: reservation.id, testGuardianPending: false, testGuardianContractId: 'spoofed',
    });
    assert.equal(createdBooking.status, 200, await createdBooking.clone().text());
    const booked = await createdBooking.json();
    assert.equal(booked.status, 'awaiting_guardian');
    assert.equal(booked.testGuardianPending, true);
    assert.equal(booked.testGuardianContractId, undefined);
    const booking = db.collection('bookings').doc(booked.id);
    const quote = db.collection('programPriceQuotes').doc();
    await quote.create({ ...price, customerId: customer.uid, status: 'draft' });
    const createdProgram = await request('create-program', admin.token, { quoteId: quote.id, bookingId: booking.id });
    assert.equal(createdProgram.status, 200, await createdProgram.clone().text());
    const programResult = await createdProgram.json();
    assert.equal(programResult.linkedBookingStatus, 'awaiting_guardian');
    assert.equal(programResult.testGuardianPending, true);
    const program = db.collection('trainingPrograms').doc(programResult.id);
    const draftResponse = await request('revise', admin.token, {
      trainingProgramId: program.id, startDate: '2090-01-02', endDate: '2090-03-31',
    });
    assert.equal(draftResponse.status, 200, await draftResponse.clone().text());
    const contract = db.collection('contracts').doc((await draftResponse.json()).id);
    const text = (await contract.get()).data().acceptedDocumentText;
    const sha = createHash('sha256').update(text).digest('hex');
    const input = {
      contractId: contract.id, guardianName: 'Fiktiv Værge', guardianEmail: guardian.email,
      guardianPhone: '12345678', relation: 'Forælder', payer: 'guardian',
    };
    assert.notEqual((await request('invite', customer.token, { ...input, payer: '' })).status, 200);
    assert.notEqual((await request('invite', other.token, input)).status, 200);
    delete process.env.CONTRACT_TEST_SIGNING;
    assert.notEqual((await request('invite', customer.token, input)).status, 200);
    process.env.CONTRACT_TEST_SIGNING = '1';

    async function invite() {
      const response = await request('invite', customer.token, input);
      assert.equal(response.status, 200, await response.clone().text());
      const result = await response.json();
      const mails = await db.collection('emulator-mail').where('invitationId', '==', result.id).get();
      const mail = mails.docs[0].data();
      const token = mail.html.match(/guardian\/([a-f0-9]{64})/)[1];
      return { id: result.id, token };
    }
    const first = await invite();
    assert.equal((await booking.get()).data().status, 'awaiting_guardian');
    const listed = await fetch(`${base}/programs`, { headers: { Authorization: `Bearer ${customer.token}` } });
    assert.equal(listed.status, 200);
    assert.equal((await listed.json()).programs[0].testContractStatus, 'test_awaiting_guardian');
    const invitation = await invite();
    assert.notEqual(first.id, invitation.id);
    assert.notEqual((await request('open', guardian.token, { token: first.token })).status, 200);
    assert.notEqual((await request('open', other.token, { token: invitation.token })).status, 200);
    assert.notEqual((await request('open', unverified.token, { token: invitation.token })).status, 200);
    const opened = await request('open', guardian.token, { token: invitation.token });
    assert.equal(opened.status, 200);
    assert.equal(opened.headers.get('cache-control'), 'no-store');
    assert.equal((await opened.json()).contractText, text);

    const signature = {
      invitationId: invitation.id, token: invitation.token, fullName: 'Fiktiv Værge',
      accepted: true, hasAuthority: true,
    };
    assert.notEqual((await request('sign', guardian.token, { ...signature, hasAuthority: false })).status, 200);
    assert.notEqual((await request('sign', other.token, signature)).status, 200);
    const invitationRef = db.collection('contractInvitations').doc(invitation.id);
    const expiresAt = (await invitationRef.get()).data().expiresAt;
    await invitationRef.update({ expiresAt: 'invalid' });
    assert.notEqual((await request('sign', guardian.token, signature)).status, 200);
    await invitationRef.update({ expiresAt: new Date(Date.now() - 1000).toISOString() });
    assert.notEqual((await request('sign', guardian.token, signature)).status, 200);
    await invitationRef.update({ expiresAt });
    await contract.update({ acceptedDocumentText: `${text}ændret` });
    assert.notEqual((await request('sign', guardian.token, signature)).status, 200);
    await contract.update({ acceptedDocumentText: text });
    await booking.update({ date: '2090-01-03' });
    assert.notEqual((await request('sign', guardian.token, signature)).status, 200);
    await booking.update({ date: '2090-01-02' });
    const conflict = db.collection('bookings').doc();
    await conflict.create({ date: '2090-01-02', timePeriod: period, status: 'confirmed' });
    assert.notEqual((await request('sign', guardian.token, signature)).status, 200);
    await conflict.delete();
    const results = await Promise.all([
      request('sign', guardian.token, signature),
      request('sign', guardian.token, signature),
    ]);
    assert.deepEqual(results.map((result) => result.status), [200, 200],
      (await Promise.all(results.map((result) => result.clone().text()))).join('\n'));
    assert.equal((await (await request('sign', guardian.token, signature)).json()).status, 'test_signed');
    assert.equal((await contract.get()).data().status, 'test_guardian_signed');
    assert.equal((await booking.get()).data().status, 'awaiting_guardian');
    assert.equal((await program.get()).data().status, 'pending');
    const saved = (await db.collection('contractSignatures').doc(`${contract.id}-test-guardian`).get()).data();
    assert.equal(saved.testOnly, true);
    assert.equal(saved.signerUid, guardian.uid);
    assert.equal(saved.acceptedDocumentText, text);
    assert.equal(saved.documentSha256, sha);
    assert.equal(saved.payer, 'guardian');
    assert.equal((await db.collection('contractEvents').where('contractId', '==', contract.id).get()).size, 1);
    assert.equal((await db.collection('consents').where('contractId', '==', contract.id).get()).size, 0);
    const revisedResponse = await request('revise', admin.token, {
      trainingProgramId: program.id, replacesContractId: contract.id,
      startDate: '2090-01-02', endDate: '2090-04-01',
    });
    assert.equal(revisedResponse.status, 200, await revisedResponse.clone().text());
    const revisedId = (await revisedResponse.json()).id;
    assert.equal((await contract.get()).data().status, 'superseded');
    assert.equal((await booking.get()).data().testGuardianContractId, revisedId);
    assert.notEqual((await request('sign', guardian.token, signature)).status, 200);
    assert.equal((await db.collection('contractSignatures').doc(`${contract.id}-test-guardian`).get()).data().status,
      'test_signed');
    const reissued = await request('invite', customer.token, { ...input, contractId: revisedId });
    assert.equal(reissued.status, 200, await reissued.clone().text());
    await booking.update({ status: 'cancelled' });
    await program.update({
      bookingReviewRequired: true, bookingReview: { reason: 'first_booking_cancelled', bookingId: booking.id },
    });
    const replacement = db.collection('bookings').doc();
    await replacement.create({
      uid: customer.uid, status: 'confirmed', serviceId: service.id, service: 'Test',
      programSelection: { months: 3, sessionsPerWeek: 2 },
    });
    const replaced = await request('replace', admin.token, {
      trainingProgramId: program.id, bookingId: replacement.id,
    });
    assert.equal(replaced.status, 200, await replaced.clone().text());
    assert.equal((await db.collection('contracts').doc(revisedId).get()).data().status, 'superseded');
    assert.equal((await program.get()).data().firstBookingId, replacement.id);
    delete process.env.CONTRACT_TEST_SIGNING;
    assert.notEqual((await request('sign', guardian.token, signature)).status, 200);
  } finally {
    process.env.CONTRACT_TEST_SIGNING = '1';
    await new Promise((resolve) => server.close(resolve));
  }
});
