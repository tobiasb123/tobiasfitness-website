const { test, after, mock } = require('node:test');
const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const path = require('node:path');
const express = require('express');
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');
const { PDFDocument, PDFArray, PDFRawStream, decodePDFRawStream } = require('pdf-lib');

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

async function extractPdfText(bytes) {
  const pdf = await PDFDocument.load(bytes);
  const lines = [];
  for (const page of pdf.getPages()) {
    const contents = page.node.Contents();
    const refs = contents instanceof PDFArray ? contents.asArray() : [contents];
    for (const ref of refs) {
      const stream = pdf.context.lookup(ref);
      assert.ok(stream instanceof PDFRawStream);
      const data = Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1');
      for (const match of data.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) {
        lines.push(Buffer.from(match[1], 'hex').toString('latin1'));
      }
    }
  }
  return lines.join('\n');
}

test('guardian test invitation and signature remain isolated and preserve pending booking', async () => {
  const server = express().use(express.json())
    .use('/invite', contracts.createGuardianInvitation)
    .use('/open', contracts.getGuardianContract)
    .use('/sign', contracts.signGuardianContract)
    .use('/archive', contracts.archiveGuardianTestContract)
    .use('/download', contracts.getContractDownloadUrl)
    .use('/minor-choice', contracts.recordMinorTestHealthChoice)
    .use('/guardian-choices', contracts.getMyGuardianTestHealthChoices)
    .use('/revoke-consent', contracts.revokeConsent)
    .use('/my-consents', contracts.getMyConsents)
    .use('/my-contracts', contracts.getMyContracts)
    .use('/programs', programs.getMyPendingPrograms)
    .use('/admin-programs', programs.getPendingPrograms)
    .use('/revise', contracts.createProgramContractDraft)
    .use('/approve', programs.approveProgramDraft)
    .use('/edit-program', programs.reviseProgramDraft)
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
    await db.collection('users').doc(other.uid).create({ admin: false });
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
      bookingKind: 'program', programStartDate: '2090-01-02',
      programSelection: { months: 3, sessionsPerWeek: 2 }, expectedPriceOre: price.totalPriceOre,
      reservationId: reservation.id, testGuardianPending: false, testGuardianContractId: 'spoofed',
    });
    assert.equal(createdBooking.status, 200, await createdBooking.clone().text());
    const booked = await createdBooking.json();
    assert.equal(booked.status, 'awaiting_guardian');
    assert.equal(booked.testGuardianPending, true);
    assert.equal(booked.testGuardianContractId, undefined);
    const booking = db.collection('bookings').doc(booked.id);
    const program = db.collection('trainingPrograms').doc(booked.trainingProgramId);
    const initialProgram = (await program.get()).data();
    const contract = db.collection('contracts').doc(initialProgram.contractId);
    const text = (await contract.get()).data().acceptedDocumentText;
    const sha = createHash('sha256').update(text).digest('hex');
    const input = {
      contractId: contract.id, guardianName: 'Fiktiv Værge', guardianEmail: guardian.email,
      guardianPhone: '12345678', relation: 'Forælder', payer: 'guardian',
    };
    assert.notEqual((await request('invite', customer.token, input)).status, 200);
    assert.equal((await request('approve', customer.token, {
      trainingProgramId: program.id, contractId: contract.id,
    })).status, 403);
    assert.equal((await request('approve', admin.token, {
      trainingProgramId: program.id, contractId: contract.id,
    })).status, 200);
    const sameEmail = await request('invite', customer.token, {
      ...input, guardianEmail: ` ${customer.email.toUpperCase()} `,
    });
    assert.equal(sameEmail.status, 400);
    assert.match((await sameEmail.json()).message, /anden e-mailadresse end kunden/);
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
    assert.notEqual((await request('minor-choice', customer.token, {
      contractId: contract.id, role: 'customer', choice: 'granted',
    })).status, 200);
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
    const filePrototype = Object.getPrototypeOf(
      getStorage(app).bucket('demo-tbfitness.appspot.com').file('test-guardian-failure'),
    );
    const failure = mock.method(filePrototype, 'save', async () => {
      throw new Error('Simulated guardian archive failure');
    });
    try {
      const failed = await request('sign', guardian.token, signature);
      assert.equal(failed.status, 500);
      assert.match((await failed.json()).message, /Testunderskriften er gemt/);
    } finally {
      failure.mock.restore();
    }
    const signatureRef = db.collection('contractSignatures').doc(`${contract.id}-test-guardian`);
    const originalSignature = (await signatureRef.get()).data();
    assert.equal(originalSignature.status, 'test_signed');
    assert.equal((await contract.get()).data().pdfSha256, undefined);
    assert.notEqual((await request('archive', other.token, { contractId: contract.id })).status, 200);
    assert.notEqual((await request('download', customer.token, { contractId: contract.id })).status, 200);
    const savedRelation = originalSignature.relation;
    const originalSave = filePrototype.save;
    const changedDuringSave = mock.method(filePrototype, 'save', async function (...args) {
      const result = await originalSave.apply(this, args);
      await signatureRef.update({ relation: 'Ændret' });
      return result;
    });
    try {
      assert.equal((await request('archive', customer.token, { contractId: contract.id })).status, 400);
    } finally {
      changedDuringSave.mock.restore();
      await signatureRef.update({ relation: savedRelation });
    }
    assert.equal((await contract.get()).data().pdfSha256, undefined);
    const uploads = [];
    let releaseUploads;
    let releaseSecond;
    const both = new Promise((resolve) => { releaseUploads = resolve; });
    const secondAllowed = new Promise((resolve) => { releaseSecond = resolve; });
    const originalPdfSave = PDFDocument.prototype.save;
    let variant = 0;
    const varied = mock.method(PDFDocument.prototype, 'save', async function (...args) {
      return Buffer.concat([Buffer.from(await originalPdfSave.apply(this, args)), Buffer.from(`\n% variant-${++variant}\n`)]);
    });
    const concurrent = mock.method(filePrototype, 'save', async function (...args) {
      uploads.push(this.name);
      const position = uploads.length;
      if (position === 2) releaseUploads();
      await both;
      if (position === 2) await secondAllowed;
      return originalSave.apply(this, args);
    });
    let results;
    let firstUrl;
    let firstBytes;
    const timeout = setTimeout(() => releaseUploads(), 10000);
    try {
      const requests = [
        request('sign', guardian.token, signature),
        request('archive', customer.token, { contractId: contract.id }),
      ];
      await both;
      assert.equal(uploads.length, 2);
      const firstResult = await Promise.race(requests);
      assert.equal(firstResult.status, 200, await firstResult.clone().text());
      const download = await request('download', customer.token, { contractId: contract.id });
      assert.equal(download.status, 200, await download.clone().text());
      firstUrl = (await download.json()).url;
      const response = await fetch(firstUrl);
      assert.equal(response.status, 200);
      firstBytes = Buffer.from(await response.arrayBuffer());
      releaseSecond();
      results = await Promise.all(requests);
    } finally {
      clearTimeout(timeout);
      releaseSecond();
      concurrent.mock.restore();
      varied.mock.restore();
    }
    assert.deepEqual(results.map((result) => result.status), [200, 200],
      (await Promise.all(results.map((result) => result.clone().text()))).join('\n'));
    const archived = await Promise.all(results.map((result) => result.json()));
    assert.equal(archived[0].pdfSha256, archived[1].pdfSha256);
    assert.notEqual(uploads[0], uploads[1]);
    const finalContract = (await contract.get()).data();
    assert.equal(createHash('sha256').update(firstBytes).digest('hex'), finalContract.pdfSha256);
    assert.deepEqual(Buffer.from(await (await fetch(firstUrl)).arrayBuffer()), firstBytes);
    assert.equal((await (await request('download', customer.token, { contractId: contract.id })).json()).url, firstUrl);
    const pdfText = await extractPdfText(firstBytes);
    for (const expected of ['TEST - IKKE JURIDISK GYLDIG', 'Underskriverens rolle: Værge',
      'Relation: Forælder', 'Oplyst betalingsansvar: Værgen', 'Helbredssamtykke: Ikke indhentet',
      'Billede- og videosamtykke: Ikke indhentet']) {
      assert.ok(pdfText.includes(expected), expected);
    }
    assert.ok(pdfText.includes('Fiktiv Værge'));
    assert.ok(pdfText.includes(guardian.email));
    assert.ok(pdfText.includes(originalSignature.signedAt));
    assert.ok(pdfText.includes(sha));
    assert.equal((await signatureRef.get()).data().signedAt, originalSignature.signedAt);
    assert.equal((await signatureRef.get()).data().pdfSha256, finalContract.pdfSha256);
    assert.equal((await request('download', other.token, { contractId: contract.id })).status, 403);
    delete process.env.CONTRACT_TEST_SIGNING;
    assert.notEqual((await request('archive', customer.token, { contractId: contract.id })).status, 200);
    assert.notEqual((await request('download', customer.token, { contractId: contract.id })).status, 200);
    process.env.CONTRACT_TEST_SIGNING = '1';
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
    assert.equal((await db.collection('contractEvents').where('contractId', '==', contract.id).get()).size, 2);
    assert.equal((await db.collection('consents').where('contractId', '==', contract.id).get()).size, 0);
    const choice = (role, value) => ({ contractId: contract.id, role, choice: value });
    const guardianChoices = (token) => fetch(`${base}/guardian-choices`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.deepEqual(await (await guardianChoices(guardian.token)).json(), [{
      contractId: contract.id, contractStatus: 'test_guardian_signed', status: 'not_decided',
    }]);
    assert.deepEqual(await (await guardianChoices(other.token)).json(), []);
    assert.notEqual((await request('minor-choice', other.token, choice('guardian', 'granted'))).status, 200);
    assert.notEqual((await request('minor-choice', customer.token, choice('guardian', 'granted'))).status, 200);
    assert.notEqual((await request('minor-choice', guardian.token, choice('customer', 'granted'))).status, 200);
    assert.notEqual((await request('minor-choice', customer.token, choice('customer', ''))).status, 200);
    assert.notEqual((await request('minor-choice', customer.token, {
      ...choice('customer', 'granted'), healthDetails: 'not permitted',
    })).status, 200);
    delete process.env.CONTRACT_TEST_SIGNING;
    assert.notEqual((await request('minor-choice', customer.token, choice('customer', 'granted'))).status, 200);
    assert.notEqual((await guardianChoices(guardian.token)).status, 200);
    process.env.CONTRACT_TEST_SIGNING = '1';
    const attempts = await Promise.all([
      request('minor-choice', customer.token, choice('customer', 'granted')),
      request('minor-choice', customer.token, choice('customer', 'granted')),
      request('minor-choice', guardian.token, choice('guardian', 'declined')),
    ]);
    assert.deepEqual(attempts.map((response) => response.status), [200, 200, 200],
      (await Promise.all(attempts.map((response) => response.clone().text()))).join('\n'));
    const customerConsent = db.collection('consents').doc(`${contract.id}-test-minor-health-customer`);
    const guardianConsent = db.collection('consents').doc(`${contract.id}-test-minor-health-guardian`);
    assert.equal((await customerConsent.get()).data().history.length, 1);
    assert.equal((await guardianConsent.get()).data().status, 'test_declined');
    assert.notEqual((await request('revoke-consent', customer.token, { consentId: guardianConsent.id })).status, 200);
    assert.notEqual((await request('revoke-consent', customer.token, { consentId: customerConsent.id })).status, 200);
    assert.equal((await request('minor-choice', customer.token, choice('customer', 'revoked'))).status, 200);
    assert.equal((await request('minor-choice', customer.token, choice('customer', 'revoked'))).status, 200);
    assert.equal((await customerConsent.get()).data().history.length, 2);
    assert.equal((await guardianConsent.get()).data().status, 'test_declined');
    assert.equal((await request('minor-choice', guardian.token, choice('guardian', 'granted'))).status, 200);
    assert.equal((await customerConsent.get()).data().status, 'test_revoked');
    assert.equal((await guardianConsent.get()).data().history.length, 2);
    const customerPrograms = await fetch(`${base}/programs`, { headers: { Authorization: `Bearer ${customer.token}` } });
    assert.deepEqual((await customerPrograms.json()).programs[0].testMinorHealthChoices, {
      customer: 'test_revoked', guardian: 'test_granted',
    });
    const adminPrograms = await fetch(`${base}/admin-programs`, { headers: { Authorization: `Bearer ${admin.token}` } });
    assert.deepEqual((await adminPrograms.json()).find((item) => item.id === program.id).testMinorHealthChoices, {
      customer: 'test_revoked', guardian: 'test_granted',
    });
    const myConsents = await fetch(`${base}/my-consents`, {
      headers: { Authorization: `Bearer ${customer.token}` },
    });
    const choices = await myConsents.json();
    assert.equal(choices.find((item) => item.testMinorRole === 'customer').status, 'test_revoked');
    assert.equal(choices.find((item) => item.testMinorRole === 'guardian').status, 'test_granted');
    assert.deepEqual(Buffer.from(await (await fetch(firstUrl)).arrayBuffer()), firstBytes);
    assert.equal((await contract.get()).data().pdfSha256, finalContract.pdfSha256);
    assert.equal((await booking.get()).data().status, 'awaiting_guardian');
    assert.equal((await program.get()).data().status, 'pending');
    const revisedResponse = await request('revise', admin.token, {
      trainingProgramId: program.id, replacesContractId: contract.id,
      startDate: '2090-01-02', endDate: '2090-04-01',
    });
    assert.equal(revisedResponse.status, 200, await revisedResponse.clone().text());
    const revisedId = (await revisedResponse.json()).id;
    assert.equal((await contract.get()).data().status, 'superseded');
    assert.notEqual((await request('minor-choice', customer.token, choice('customer', 'granted'))).status, 200);
    assert.notEqual((await request('minor-choice', guardian.token, choice('guardian', 'declined'))).status, 200);
    await invitationRef.update({ expiresAt: new Date(Date.now() - 1000).toISOString() });
    assert.equal((await request('minor-choice', guardian.token, choice('guardian', 'revoked'))).status, 200);
    assert.equal((await guardianConsent.get()).data().status, 'test_revoked');
    assert.equal((await guardianConsent.get()).data().history.length, 3);
    assert.deepEqual((await (await guardianChoices(guardian.token)).json())[0], {
      contractId: contract.id, contractStatus: 'superseded', status: 'test_revoked',
    });
    assert.deepEqual(Buffer.from(await (await fetch(firstUrl)).arrayBuffer()), firstBytes);
    const historicalDownload = await request('download', customer.token, { contractId: contract.id });
    assert.equal(historicalDownload.status, 200);
    assert.equal((await historicalDownload.json()).url, firstUrl);
    assert.equal((await booking.get()).data().testGuardianContractId, revisedId);
    assert.notEqual((await request('sign', guardian.token, signature)).status, 200);
    assert.equal((await db.collection('contractSignatures').doc(`${contract.id}-test-guardian`).get()).data().status,
      'test_signed');
    assert.notEqual((await request('invite', customer.token, { ...input, contractId: revisedId })).status, 200);
    assert.equal((await request('approve', admin.token, {
      trainingProgramId: program.id, contractId: revisedId,
    })).status, 200);
    const reissued = await request('invite', customer.token, { ...input, contractId: revisedId });
    assert.equal(reissued.status, 200, await reissued.clone().text());
    const newInvitation = (await reissued.json()).id;
    const newMail = await db.collection('emulator-mail').where('invitationId', '==', newInvitation).get();
    const newToken = newMail.docs[0].data().html.match(/guardian\/([a-f0-9]{64})/)[1];
    const secondFailure = mock.method(filePrototype, 'save', async () => { throw new Error('Simulated archive failure'); });
    try {
      assert.equal((await request('sign', guardian.token, {
        ...signature, invitationId: newInvitation, token: newToken,
      })).status, 500);
    } finally {
      secondFailure.mock.restore();
    }
    const secondRevision = await request('revise', admin.token, {
      trainingProgramId: program.id, replacesContractId: revisedId,
      startDate: '2090-01-02', endDate: '2090-04-02',
    });
    assert.equal(secondRevision.status, 200, await secondRevision.clone().text());
    const secondRevisedId = (await secondRevision.json()).id;
    const myContracts = await fetch(`${base}/my-contracts`, {
      headers: { Authorization: `Bearer ${customer.token}` },
    });
    assert.equal((await myContracts.json()).find((item) => item.id === revisedId).guardianTestArchiveAvailable, true);
    assert.equal((await request('archive', customer.token, { contractId: revisedId })).status, 200);
    assert.equal((await request('download', customer.token, { contractId: revisedId })).status, 200);
    await booking.update({ status: 'cancelled' });
    await program.update({
      bookingReviewRequired: true, bookingReview: { reason: 'first_booking_cancelled', bookingId: booking.id },
    });
    const replacement = db.collection('bookings').doc();
    await replacement.create({
      uid: customer.uid, status: 'confirmed', serviceId: service.id, service: 'Test',
      date: '2090-02-01',
      programSelection: { months: 3, sessionsPerWeek: 2 },
    });
    const replaced = await request('replace', admin.token, {
      trainingProgramId: program.id, bookingId: replacement.id,
    });
    assert.equal(replaced.status, 200, await replaced.clone().text());
    assert.equal((await db.collection('contracts').doc(secondRevisedId).get()).data().status, 'superseded');
    assert.equal((await program.get()).data().firstBookingId, replacement.id);
    assert.ok((await program.get()).data().contractId);

    const anotherReservation = db.collection('bookingReservations').doc();
    await anotherReservation.create({
      customerId: customer.uid, date: '2090-01-09', startTime: '09:00', endTime: '10:00',
      status: 'active', expiresAt: new Date(Date.now() + 60000).toISOString(),
    });
    const anotherResponse = await request('book', customer.token, {
      date: '2090-01-09', timePeriod: period, service: 'Test', serviceId: service.id,
      bookingKind: 'program', programStartDate: '2090-01-09',
      programSelection: { months: 3, sessionsPerWeek: 2 }, expectedPriceOre: price.totalPriceOre,
      reservationId: anotherReservation.id,
    });
    assert.equal(anotherResponse.status, 200, await anotherResponse.clone().text());
    const another = await anotherResponse.json();
    const anotherProgram = db.collection('trainingPrograms').doc(another.trainingProgramId);
    const anotherContractId = (await anotherProgram.get()).data().contractId;
    assert.equal((await request('approve', admin.token, {
      trainingProgramId: anotherProgram.id, contractId: anotherContractId,
    })).status, 200);
    const initialInvitation = await request('invite', customer.token, { ...input, contractId: anotherContractId });
    assert.equal(initialInvitation.status, 200, await initialInvitation.clone().text());
    const invitationId = (await initialInvitation.json()).id;
    const revisedProgram = await request('edit-program', admin.token, {
      trainingProgramId: anotherProgram.id, contractId: anotherContractId, startDate: '2090-01-09',
      months: 3, sessionsPerWeek: 2, discountBasisPoints: 500,
    });
    assert.equal(revisedProgram.status, 200, await revisedProgram.clone().text());
    const newContractId = (await revisedProgram.json()).contractId;
    assert.equal((await db.collection('contractInvitations').doc(invitationId).get()).data().status, 'superseded');
    assert.equal((await db.collection('bookings').doc(another.id).get()).data().testGuardianContractId, undefined);
    assert.equal((await anotherProgram.get()).data().approvedContractId, undefined);
    assert.notEqual((await request('invite', customer.token, { ...input, contractId: newContractId })).status, 200);
    assert.equal((await request('approve', admin.token, {
      trainingProgramId: anotherProgram.id, contractId: newContractId,
    })).status, 200);
    assert.equal((await request('invite', customer.token, { ...input, contractId: newContractId })).status, 200);
    delete process.env.CONTRACT_TEST_SIGNING;
    assert.notEqual((await request('sign', guardian.token, signature)).status, 200);
  } finally {
    process.env.CONTRACT_TEST_SIGNING = '1';
    await new Promise((resolve) => server.close(resolve));
  }
});
