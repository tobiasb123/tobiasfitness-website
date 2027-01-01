const { test, after, mock } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const path = require('node:path');
const express = require('express');
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');
const { PDFDocument, PDFArray, PDFRawStream, decodePDFRawStream } = require('pdf-lib');

const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const storageHost = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
if (process.env.CUSTOMER_PROGRAM_TEST !== '1' ||
    !/^127\.0\.0\.1:\d+$/.test(firestoreHost || '') ||
    !/^127\.0\.0\.1:\d+$/.test(authHost || '') ||
    !/^127\.0\.0\.1:\d+$/.test(storageHost || '')) {
  throw new Error('Customer program tests require explicit opt-in and local Auth, Firestore and Storage emulators.');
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

test('creates an idempotent pending program only for a matching quote and booking', async () => {
  const server = express().use(express.json())
    .use('/create', handlers.createPendingProgram)
    .use('/list', handlers.getPendingPrograms)
    .use('/my-programs', handlers.getMyPendingPrograms)
    .use('/review', handlers.reviewPendingProgramBooking)
    .use('/approve', handlers.approveProgramDraft)
    .use('/replace', handlers.replaceCancelledProgramBooking)
    .use('/assess-test-health', handlers.assessTestHealthConsent)
    .use('/contract', contracts.createProgramContractDraft)
    .use('/my-contracts', contracts.getMyContracts)
    .use('/sign', contracts.signContract)
    .use('/my-consents', contracts.getMyConsents)
    .use('/revoke-consent', contracts.revokeConsent)
    .use('/download-contract', contracts.getContractDownloadUrl)
    .listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const password = 'fictitious-test-password';
  async function createUser(admin) {
    const email = `program-${crypto.randomUUID()}@example.invalid`;
    const user = await auth.createUser({ email, password, emailVerified: true });
    await db.collection('users').doc(user.uid).create({
      email, admin, firstName: 'Fiktiv', lastName: 'Test', dateOfBirth: '1990-01-15',
    });
    const response = await fetch(
      `http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key`,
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
      date: '2030-01-15',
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
    assert.equal((await db.collection('trainingPrograms').where('customerId', '==', customer.uid).get()).size, 1);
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
    assert.equal((await db.collection('contracts').where('customerId', '==', customer.uid).get()).size, 0);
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
    assert.equal((await db.collection('contracts').where('customerId', '==', customer.uid).get()).size, 1);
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
    assert.equal((await db.collection('contracts').where('customerId', '==', customer.uid).get()).size, 2);
    const myContracts = await fetch(`${base}/my-contracts`, {
      headers: { Authorization: `Bearer ${customer.token}` },
    });
    assert.ok((await myContracts.json()).some((item) => item.id === draft.id));
    const otherContracts = await fetch(`${base}/my-contracts`, {
      headers: { Authorization: `Bearer ${other.token}` },
    });
    assert.equal((await otherContracts.json()).length, 0);
    await db.collection('trainingPrograms').doc(first.id).update({
      bookingReviewRequired: true,
      bookingReview: { reason: 'first_booking_rescheduled', bookingId: booking.id, at: '2030-01-02T00:00:00.000Z' },
    });
    assert.notEqual((await createContract(admin.token, revisedInput)).status, 200);
    const reviewedPrograms = await fetch(`${base}/my-programs`, {
      headers: { Authorization: `Bearer ${customer.token}` },
    });
    const reviewedSummary = (await reviewedPrograms.json()).programs[0];
    assert.equal(reviewedSummary.bookingReviewRequired, true);
    assert.equal(reviewedSummary.bookingReviewReason, 'first_booking_rescheduled');
    const reviewedAdminList = await fetch(`${base}/list`, {
      headers: { Authorization: `Bearer ${admin.token}` },
    });
    const reviewedAdminProgram = (await reviewedAdminList.json()).find((item) => item.id === first.id);
    assert.equal(reviewedAdminProgram.bookingReviewRequired, true);
    const reviewBooking = (token, body) => fetch(`${base}/review`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    const reviewInput = { trainingProgramId: first.id, note: 'Kontrolleret ombooking med kunden' };
    assert.equal((await reviewBooking(customer.token, reviewInput)).status, 403);
    assert.equal((await reviewBooking(admin.token, { ...reviewInput, note: ' ' })).status, 400);
    const reviewResponse = await reviewBooking(admin.token, reviewInput);
    assert.equal(reviewResponse.status, 200, JSON.stringify(await reviewResponse.json()));
    const resolvedDraftResponse = await createContract(admin.token, {
      ...revisedInput, replacesContractId: revised.id, endDate: '2030-04-02',
    });
    const resolvedDraft = await resolvedDraftResponse.json();
    assert.equal(resolvedDraftResponse.status, 200, JSON.stringify(resolvedDraft));
    const reviewedProgramData = (await db.collection('trainingPrograms').doc(first.id).get()).data();
    assert.equal(reviewedProgramData.bookingReviewRequired, false);
    assert.equal(reviewedProgramData.bookingReview.reviewedBy, admin.uid);
    assert.equal(reviewedProgramData.bookingReview.reviewNote, reviewInput.note);
    assert.equal(reviewedProgramData.bookingReviewHistory.at(-1).status, 'reviewed');
    const supersededSign = await fetch(`${base}/sign`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customer.token}` },
      body: JSON.stringify({ contractId: draft.id, accepted: true }),
    });
    assert.notEqual(supersededSign.status, 200);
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
      sessions: 24, firstBookingId: booking.id, firstBookingStatus: 'confirmed', contractId: resolvedDraft.id,
      contractApproved: false,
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
    await db.collection('trainingPrograms').doc(first.id).update({ contractId: resolvedDraft.id });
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

    const firestoreUrl = `http://${firestoreHost}/v1/projects/demo-tbfitness/databases/(default)/documents/trainingPrograms/${first.id}`;
    const requestDocument = (token, method = 'GET') => fetch(firestoreUrl, {
      method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(method === 'PATCH' ? { body: JSON.stringify({ fields: { status: { stringValue: 'active' } } }) } : {}),
    });
    assert.equal((await requestDocument(customer.token)).status, 200);
    assert.equal((await requestDocument(admin.token)).status, 200);
    assert.equal((await requestDocument(other.token)).status, 403);
    assert.equal((await requestDocument(customer.token, 'PATCH')).status, 403);
    assert.equal((await requestDocument(admin.token, 'PATCH')).status, 403);

    const replacementProgram = db.collection('trainingPrograms').doc();
    const cancelledBooking = db.collection('bookings').doc();
    const replacementBooking = db.collection('bookings').doc();
    const oldContract = db.collection('contracts').doc();
    const replacementSelection = { months: 3, sessionsPerWeek: 2 };
    await replacementProgram.create({
      customerId: customer.uid, kind: 'quote-draft-v1', status: 'pending', priceStatus: 'proposed',
      serviceId: service.id, serviceName: 'Testtræning', firstBookingId: cancelledBooking.id,
      quoteId: 'replacement-quote', priceSnapshot: first.priceSnapshot, contractId: oldContract.id,
      bookingReviewRequired: true,
      bookingReview: {
        reason: 'first_booking_cancelled', bookingId: cancelledBooking.id, at: '2030-01-02T00:00:00.000Z',
      },
    });
    await cancelledBooking.create({
      uid: customer.uid, status: 'cancelled', trainingProgramId: replacementProgram.id,
    });
    await replacementBooking.create({
      uid: customer.uid, status: 'confirmed', service: 'Testtræning', serviceId: service.id,
      date: '2030-01-16',
      programSelection: replacementSelection,
    });
    const referenceContract = (await db.collection('contracts').doc(resolvedDraft.id).get()).data();
    const oldText = referenceContract.acceptedDocumentText
      .replace('Fulde navn: Fiktiv Test', 'Fulde navn: Ændret Test')
      .replace(`Kontrakt-ID: ${resolvedDraft.id}`, `Kontrakt-ID: ${oldContract.id}`);
    await oldContract.create({
      customerId: customer.uid, trainingProgramId: replacementProgram.id,
      bookingId: cancelledBooking.id, status: 'draft', templateId: referenceContract.templateId,
      templateVersion: referenceContract.templateVersion, startDate: referenceContract.startDate,
      endDate: referenceContract.endDate, acceptedDocumentText: oldText,
      sha256: createHash('sha256').update(oldText).digest('hex'),
    });
    const replaceBooking = (token, bookingId) => fetch(`${base}/replace`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ trainingProgramId: replacementProgram.id, bookingId }),
    });
    assert.equal((await replaceBooking(customer.token, replacementBooking.id)).status, 403);
    await replacementBooking.update({ programSelection: { months: 6, sessionsPerWeek: 2 } });
    assert.equal((await replaceBooking(admin.token, replacementBooking.id)).status, 400);
    assert.equal((await replacementProgram.get()).data().firstBookingId, cancelledBooking.id);
    assert.equal((await oldContract.get()).data().status, 'draft');
    await replacementBooking.update({ programSelection: replacementSelection });
    const replacementResponse = await replaceBooking(admin.token, replacementBooking.id);
    const replacementResult = await replacementResponse.json();
    assert.equal(replacementResponse.status, 200, JSON.stringify(replacementResult));
    assert.equal(replacementResult.firstBookingId, replacementBooking.id);
    assert.equal(replacementResult.bookingReviewRequired, true);
    assert.equal(replacementResult.supersededContractId, oldContract.id);
    assert.equal((await oldContract.get()).data().status, 'superseded');
    assert.equal((await oldContract.get()).data().supersededReason, 'first_booking_replaced');
    assert.equal((await cancelledBooking.get()).data().trainingProgramId, replacementProgram.id);
    assert.equal((await replacementBooking.get()).data().trainingProgramId, replacementProgram.id);
    const updatedReplacementProgram = (await replacementProgram.get()).data();
    assert.equal(updatedReplacementProgram.firstBookingId, replacementBooking.id);
    assert.ok(updatedReplacementProgram.contractId);
    assert.equal(updatedReplacementProgram.bookingReviewRequired, true);
    assert.equal(updatedReplacementProgram.bookingReview.reason, 'first_booking_replaced');
    assert.equal(updatedReplacementProgram.bookingReviewHistory[0].status, 'replacement_linked');
    const reviewedReplacement = await reviewBooking(admin.token, {
      trainingProgramId: replacementProgram.id, note: 'Ny booking og ydelse kontrolleret',
    });
    assert.equal(reviewedReplacement.status, 200, JSON.stringify(await reviewedReplacement.json()));
    const newContractBody = { id: updatedReplacementProgram.contractId };
    assert.equal((await replacementBooking.get()).data().contractId, newContractBody.id);
    assert.equal(
      (await db.collection('contracts').doc(newContractBody.id).get()).data().bookingId,
      replacementBooking.id,
    );
    const customerContracts = await fetch(`${base}/my-contracts`, {
      headers: { Authorization: `Bearer ${customer.token}` },
    });
    const customerContractHistory = await customerContracts.json();
    assert.equal(customerContracts.status, 200);
    assert.equal(
      customerContractHistory.find((contract) => contract.id === oldContract.id).status,
      'superseded',
    );
    const sign = (token, input) => fetch(`${base}/sign`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(input),
    });
    const signatureInput = {
      contractId: newContractBody.id,
      fullName: 'Ændret Test',
      accepted: true,
      idempotencyKey: 'replacement-signature-test',
      consents: { health: 'declined' },
    };
    const approve = (trainingProgramId, contractId) => fetch(`${base}/approve`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.token}` },
      body: JSON.stringify({ trainingProgramId, contractId }),
    });
    const replacementApproval = await approve(replacementProgram.id, newContractBody.id);
    assert.equal(replacementApproval.status, 200, await replacementApproval.clone().text());
    const originalApproval = await approve(first.id, resolvedDraft.id);
    assert.equal(originalApproval.status, 200, await originalApproval.clone().text());
    const signingList = await fetch(`${base}/my-contracts`, {
      headers: { Authorization: `Bearer ${customer.token}` },
    });
    assert.equal((await signingList.json()).find((contract) => contract.id === newContractBody.id)
      .testSigningAvailable, true);
    const signingFlag = process.env.CONTRACT_TEST_SIGNING;
    delete process.env.CONTRACT_TEST_SIGNING;
    assert.equal((await sign(customer.token, signatureInput)).status, 400);
    process.env.CONTRACT_TEST_SIGNING = signingFlag;
    await db.collection('users').doc(customer.uid).update({ dateOfBirth: '2010-01-15' });
    assert.equal((await sign(customer.token, signatureInput)).status, 400);
    await db.collection('users').doc(customer.uid).update({ dateOfBirth: '1990-01-15' });
    await auth.updateUser(customer.uid, { emailVerified: false });
    assert.equal((await sign(customer.token, signatureInput)).status, 400);
    await auth.updateUser(customer.uid, { emailVerified: true });
    assert.equal((await sign(customer.token, { ...signatureInput, accepted: false })).status, 400);
    assert.equal((await sign(customer.token, { ...signatureInput, consents: {} })).status, 400);

    await db.collection('users').doc(customer.uid).update({ firstName: 'Fiktiv' });
    const declinedSignature = {
      ...signatureInput,
      contractId: resolvedDraft.id,
      fullName: 'Fiktiv Test',
      idempotencyKey: 'declined-signature-test',
      consents: { health: 'declined' },
    };
    const filePrototype = Object.getPrototypeOf(
      getStorage(app).bucket('demo-tbfitness.appspot.com').file('test-failure'),
    );
    const saveFailure = mock.method(filePrototype, 'save', async () => {
      throw new Error('Simulated test-only Storage failure');
    });
    try {
      const failedResponse = await sign(customer.token, declinedSignature);
      assert.equal(failedResponse.status, 500);
      assert.match((await failedResponse.json()).message, /Testunderskriften er gemt/);
    } finally {
      saveFailure.mock.restore();
    }
    const pendingContractRef = db.collection('contracts').doc(resolvedDraft.id);
    const pendingSignatureRef = db.collection('contractSignatures').doc(`${resolvedDraft.id}-test-customer`);
    const pendingContract = (await pendingContractRef.get()).data();
    const pendingSignature = (await pendingSignatureRef.get()).data();
    assert.equal(pendingContract.status, 'test_signing');
    assert.equal(pendingSignature.status, 'test_pending_pdf');
    assert.equal((await db.collection('consents').doc(`${resolvedDraft.id}-test-health`).get()).exists, false);
    const pendingProgramResponse = await getMyPrograms(customer.token);
    assert.equal(pendingProgramResponse.status, 200);
    const pendingProgram = (await pendingProgramResponse.json()).programs.find((item) => item.id === first.id);
    assert.equal(pendingProgram.testContractStatus, 'test_signing');
    assert.equal(pendingProgram.testHealthConsentStatus, undefined);
    const resumeList = await fetch(`${base}/my-contracts`, {
      headers: { Authorization: `Bearer ${customer.token}` },
    });
    const resumeContract = (await resumeList.json()).find((item) => item.id === resolvedDraft.id);
    assert.deepEqual(resumeContract.testSigningAttempt, { fullName: 'Fiktiv Test', healthConsent: 'declined' });
    assert.equal((await sign(customer.token, {
      ...declinedSignature, consents: { health: 'granted' },
    })).status, 400);
    await pendingContractRef.update({ acceptedDocumentText: `${pendingContract.acceptedDocumentText}\nÆndret` });
    assert.equal((await sign(customer.token, declinedSignature)).status, 400);
    assert.equal((await pendingSignatureRef.get()).data().status, 'test_pending_pdf');
    await pendingContractRef.update({ acceptedDocumentText: pendingContract.acceptedDocumentText });
    const originalSave = filePrototype.save;
    const changedDuringSave = mock.method(filePrototype, 'save', async function (...args) {
      const result = await originalSave.apply(this, args);
      await pendingContractRef.update({ acceptedDocumentText: `${pendingContract.acceptedDocumentText}\nÆndret` });
      return result;
    });
    try {
      assert.equal((await sign(customer.token, declinedSignature)).status, 400);
    } finally {
      changedDuringSave.mock.restore();
    }
    assert.equal((await pendingSignatureRef.get()).data().status, 'test_pending_pdf');
    assert.equal((await db.collection('consents').doc(`${resolvedDraft.id}-test-health`).get()).exists, false);
    await pendingContractRef.update({ acceptedDocumentText: pendingContract.acceptedDocumentText });
    const changedConsentDuringSave = mock.method(filePrototype, 'save', async function (...args) {
      try {
        return await originalSave.apply(this, args);
      } finally {
        await pendingSignatureRef.update({ consentChoices: { health: 'granted' } });
      }
    });
    try {
      assert.equal((await sign(customer.token, declinedSignature)).status, 400);
    } finally {
      changedConsentDuringSave.mock.restore();
    }
    assert.equal((await pendingSignatureRef.get()).data().status, 'test_pending_pdf');
    assert.equal((await db.collection('consents').doc(`${resolvedDraft.id}-test-health`).get()).exists, false);
    await pendingSignatureRef.update({ consentChoices: pendingSignature.consentChoices });
    const declinedResponse = await sign(customer.token, declinedSignature);
    assert.equal(declinedResponse.status, 200, await declinedResponse.text());
    const completedSignature = (await pendingSignatureRef.get()).data();
    assert.equal(completedSignature.signedAt, pendingSignature.signedAt);
    assert.equal(completedSignature.documentSha256, pendingSignature.documentSha256);
    assert.deepEqual(completedSignature.history.map((item) => item.type), [
      'test_signing_started', 'test_pdf_archived',
    ]);
    assert.equal(
      (await db.collection('consents').doc(`${resolvedDraft.id}-test-health`).get()).data().status,
      'test_declined',
    );
    const declinedContract = (await pendingContractRef.get()).data();
    const [declinedPdfBytes] = await getStorage(app).bucket('demo-tbfitness.appspot.com')
      .file(declinedContract.pdfStoragePath).download();
    const declinedPdfText = await extractPdfText(declinedPdfBytes);
    assert.ok(declinedPdfText.includes('TEST - IKKE JURIDISK GYLDIG'));
    assert.ok(declinedPdfText.includes('Helbredssamtykke: Afslået'));
    assert.ok(declinedPdfText.includes('Billede- og videosamtykke: Ikke indhentet'));
    assert.ok(!declinedPdfText.includes('Helbredssamtykke: Givet'));
    assert.equal(createHash('sha256').update(declinedPdfBytes).digest('hex'), declinedContract.pdfSha256);
    const declinedProgramsResponse = await getMyPrograms(customer.token);
    assert.equal(declinedProgramsResponse.status, 200);
    const declinedProgram = (await declinedProgramsResponse.json()).programs.find((item) => item.id === first.id);
    assert.equal(declinedProgram.testContractStatus, 'test_signed');
    assert.equal(declinedProgram.testHealthConsentStatus, 'test_declined');
    const declinedAdminList = await fetch(`${base}/list`, { headers: { Authorization: `Bearer ${admin.token}` } });
    const declinedAdminProgram = (await declinedAdminList.json()).find((item) => item.id === first.id);
    assert.equal(declinedAdminProgram.testHealthConsentStatus, 'test_declined');
    assert.match(declinedAdminProgram.testHealthConsentRevision, /^\d+:\d+$/);
    assert.equal(declinedProgram.testHealthConsentRevision, undefined);
    const assess = (token, input) => fetch(`${base}/assess-test-health`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(input),
    });
    const assessmentInput = {
      trainingProgramId: first.id,
      consentRevision: declinedAdminProgram.testHealthConsentRevision,
      outcome: 'can_proceed',
    };
    assert.equal((await assess(customer.token, assessmentInput)).status, 403);
    assert.equal((await assess(other.token, assessmentInput)).status, 403);
    assert.equal((await assess(admin.token, { ...assessmentInput, outcome: 'invalid' })).status, 400);
    assert.equal((await assess(admin.token, { ...assessmentInput, note: 'not allowed' })).status, 400);
    const assessmentResponse = await assess(admin.token, assessmentInput);
    assert.equal(assessmentResponse.status, 200);
    const assessmentResult = await assessmentResponse.json();
    assert.equal(assessmentResult.outcome, 'can_proceed');
    assert.equal((await assess(admin.token, assessmentInput)).status, 400);
    const assessedConsent = (await db.collection('consents').doc(`${resolvedDraft.id}-test-health`).get()).data();
    assert.equal(assessedConsent.status, 'test_declined');
    assert.equal(assessedConsent.testAssessment.assessedBy, admin.uid);
    assert.equal(assessedConsent.testAssessment.consentStatus, 'test_declined');
    assert.equal(assessedConsent.testAssessment.consentDecisionAt, assessedConsent.decidedAt);
    assert.equal(assessedConsent.testAssessmentHistory.length, 1);
    assert.equal((await db.collection('trainingPrograms').doc(first.id).get()).data().status, 'pending');
    const assessedCustomer = (await (await getMyPrograms(customer.token)).json()).programs
      .find((item) => item.id === first.id);
    assert.deepEqual(assessedCustomer.testHealthConsentAssessment, assessmentResult);
    assert.equal(assessedCustomer.testHealthConsentRevision, undefined);
    const assessedAdmin = (await (await fetch(`${base}/list`, {
      headers: { Authorization: `Bearer ${admin.token}` },
    })).json()).find((item) => item.id === first.id);
    assert.deepEqual(assessedAdmin.testHealthConsentAssessment, assessmentResult);
    assert.notEqual(assessedAdmin.testHealthConsentRevision, assessmentInput.consentRevision);
    const correction = await assess(admin.token, {
      ...assessmentInput, consentRevision: assessedAdmin.testHealthConsentRevision, outcome: 'cannot_proceed',
    });
    assert.equal(correction.status, 200);
    assert.equal((await correction.json()).outcome, 'cannot_proceed');
    const correctedConsent = (await db.collection('consents').doc(`${resolvedDraft.id}-test-health`).get()).data();
    assert.deepEqual(correctedConsent.testAssessmentHistory.map((item) => item.outcome), [
      'can_proceed', 'cannot_proceed',
    ]);
    assert.notEqual(correctedConsent.testAssessmentHistory[0].id, correctedConsent.testAssessmentHistory[1].id);
    assert.equal(correctedConsent.status, 'test_declined');
    assert.equal((await getMyPrograms(other.token)).status, 200);
    assert.deepEqual((await (await getMyPrograms(other.token)).json()).programs, []);
    const declinedConsentRef = db.collection('consents').doc(`${resolvedDraft.id}-test-health`);
    await declinedConsentRef.update({ decidedAt: '2031-01-01T00:00:00.000Z' });
    const changedDecision = (await (await getMyPrograms(customer.token)).json()).programs
      .find((item) => item.id === first.id);
    assert.equal(changedDecision.testHealthConsentAssessment, undefined);
    await declinedConsentRef.update({ decidedAt: assessedConsent.decidedAt });
    await declinedConsentRef.update({ customerId: other.uid });
    const inconsistentResponse = await getMyPrograms(customer.token);
    assert.equal(inconsistentResponse.status, 200);
    assert.equal((await inconsistentResponse.json()).programs.find((item) => item.id === first.id)
      .testHealthConsentStatus, 'unavailable');
    await declinedConsentRef.update({ customerId: customer.uid });
    delete process.env.CONTRACT_TEST_SIGNING;
    try {
      assert.equal((await getMyPrograms(customer.token)).status, 400);
      assert.equal((await assess(admin.token, {
        ...assessmentInput, consentRevision: assessedAdmin.testHealthConsentRevision,
      })).status, 400);
      const noTestList = await fetch(`${base}/list`, { headers: { Authorization: `Bearer ${admin.token}` } });
      assert.equal((await noTestList.json()).find((item) => item.id === first.id).testHealthConsentStatus, undefined);
    } finally {
      process.env.CONTRACT_TEST_SIGNING = signingFlag;
    }

    await db.collection('users').doc(customer.uid).update({ firstName: 'Ændret' });
    signatureInput.consents.health = 'granted';
    const uploads = [];
    let releaseUploads;
    let releaseSecondUpload;
    let uploadBarrierTimer;
    const bothUploadsStarted = new Promise((resolve, reject) => {
      releaseUploads = resolve;
      uploadBarrierTimer = setTimeout(() => reject(new Error('Both test uploads did not start')), 10000);
    });
    const secondUploadAllowed = new Promise((resolve) => { releaseSecondUpload = resolve; });
    const originalPdfSave = PDFDocument.prototype.save;
    let pdfVariant = 0;
    const variedPdfs = mock.method(PDFDocument.prototype, 'save', async function (...args) {
      const bytes = await originalPdfSave.apply(this, args);
      return Buffer.concat([Buffer.from(bytes), Buffer.from(`\n% test-variant-${++pdfVariant}\n`)]);
    });
    const concurrentSaves = mock.method(filePrototype, 'save', async function (...args) {
      uploads.push({ path: this.name, options: args[1] });
      const position = uploads.length;
      if (position === 2) releaseUploads();
      await bothUploadsStarted;
      if (position === 2) await secondUploadAllowed;
      return originalSave.apply(this, args);
    });
    let signedResponses;
    let firstDownloadUrl;
    let firstDownloadedBytes;
    try {
      const requests = [sign(customer.token, signatureInput), sign(customer.token, signatureInput)];
      await bothUploadsStarted;
      const firstResponse = await Promise.race(requests);
      assert.equal(firstResponse.status, 200, await firstResponse.clone().text());
      const firstDownload = await fetch(`${base}/download-contract`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customer.token}` },
        body: JSON.stringify({ contractId: newContractBody.id }),
      });
      assert.equal(firstDownload.status, 200, await firstDownload.clone().text());
      firstDownloadUrl = (await firstDownload.json()).url;
      const firstPdf = await fetch(firstDownloadUrl);
      assert.equal(firstPdf.status, 200);
      firstDownloadedBytes = Buffer.from(await firstPdf.arrayBuffer());
      releaseSecondUpload();
      signedResponses = await Promise.all(requests);
    } finally {
      releaseSecondUpload();
      clearTimeout(uploadBarrierTimer);
      concurrentSaves.mock.restore();
      variedPdfs.mock.restore();
    }
    const signedResults = await Promise.all(signedResponses.map((response) => response.json()));
    assert.deepEqual(
      signedResponses.map((response) => response.status),
      [200, 200],
      JSON.stringify(signedResults),
    );
    assert.equal(signedResults[0].status, 'test_signed');
    assert.equal(signedResults[0].id, signedResults[1].id);
    assert.equal(signedResults[0].pdfSha256, signedResults[1].pdfSha256);
    assert.equal(uploads.length, 2);
    assert.notEqual(uploads[0].path, uploads[1].path);
    assert.equal(uploads[0].options.preconditionOpts.ifGenerationMatch, 0);
    assert.equal(uploads[1].options.preconditionOpts.ifGenerationMatch, 0);
    assert.notEqual(uploads[0].options.metadata.metadata.firebaseStorageDownloadTokens,
      uploads[1].options.metadata.metadata.firebaseStorageDownloadTokens);
    const signedContract = (await db.collection('contracts').doc(newContractBody.id).get()).data();
    assert.equal(signedContract.status, 'test_signed');
    assert.equal(signedContract.testOnly, true);
    assert.equal(signedContract.trainingProgramId, replacementProgram.id);
    assert.equal((await replacementProgram.get()).data().status, 'pending');
    const signature = (await db.collection('contractSignatures')
      .doc(`${newContractBody.id}-test-customer`).get()).data();
    assert.equal(signature.status, 'test_signed');
    assert.equal(signature.signerUid, customer.uid);
    assert.equal(signature.bookingId, replacementBooking.id);
    assert.equal(signature.trainingProgramId, replacementProgram.id);
    assert.equal(signature.templateVersion, '1.2');
    assert.equal(signature.fullName, 'Ændret Test');
    assert.equal(signature.verifiedEmail, (await auth.getUser(customer.uid)).email);
    assert.equal(signature.authenticationMethod, 'firebase-email-password-test');
    assert.equal(signature.testOnly, true);
    assert.equal(signature.documentSha256, signedContract.sha256);
    assert.equal(signature.acceptedDocumentText, signedContract.acceptedDocumentText);
    assert.ok(signature.history.some((item) => item.type === 'test_pdf_archived'));
    assert.equal((await db.collection('contractSignatures').get()).size, 2);
    const healthConsent = await db.collection('consents').doc(`${newContractBody.id}-test-health`).get();
    assert.equal(healthConsent.data().testOnly, true);
    assert.equal(healthConsent.data().status, 'test_granted');
    assert.equal(healthConsent.data().history.length, 1);
    const grantedPrograms = (await (await getMyPrograms(customer.token)).json()).programs;
    assert.equal(grantedPrograms.find((item) => item.id === replacementProgram.id).testHealthConsentStatus, 'test_granted');
    assert.equal((await assess(admin.token, {
      trainingProgramId: replacementProgram.id,
      consentRevision: assessedAdmin.testHealthConsentRevision,
      outcome: 'cannot_proceed',
    })).status, 400);
    const [pdfBytes] = await getStorage(app).bucket('demo-tbfitness.appspot.com')
      .file(signedContract.pdfStoragePath).download();
    assert.equal(pdfBytes.subarray(0, 5).toString(), '%PDF-');
    assert.equal(createHash('sha256').update(pdfBytes).digest('hex'), signedContract.pdfSha256);
    const grantedPdfText = await extractPdfText(pdfBytes);
    assert.ok(grantedPdfText.includes('Helbredssamtykke: Givet'));
    assert.ok(!grantedPdfText.includes('Helbredssamtykke: Afslået'));
    assert.ok(grantedPdfText.includes('Billede- og videosamtykke: Ikke indhentet'));
    const downloadResponse = await fetch(`${base}/download-contract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customer.token}` },
      body: JSON.stringify({ contractId: newContractBody.id }),
    });
    const downloadResult = await downloadResponse.json();
    assert.equal(downloadResponse.status, 200, JSON.stringify(downloadResult));
    const downloadedPdf = await fetch(downloadResult.url);
    assert.equal(downloadedPdf.status, 200);
    assert.equal(
      createHash('sha256').update(Buffer.from(await downloadedPdf.arrayBuffer())).digest('hex'),
      signedContract.pdfSha256,
    );
    const [downloadMetadata] = await getStorage(app).bucket('demo-tbfitness.appspot.com')
      .file(signedContract.pdfStoragePath).getMetadata();
    const archivedUpload = uploads.find((upload) => upload.path === signedContract.pdfStoragePath);
    assert.ok(archivedUpload);
    assert.equal(downloadMetadata.metadata.firebaseStorageDownloadTokens,
      archivedUpload.options.metadata.metadata.firebaseStorageDownloadTokens);
    const stillDownloadable = await fetch(firstDownloadUrl);
    assert.equal(stillDownloadable.status, 200);
    assert.deepEqual(Buffer.from(await stillDownloadable.arrayBuffer()), firstDownloadedBytes);
    assert.equal(createHash('sha256').update(firstDownloadedBytes).digest('hex'), signedContract.pdfSha256);
    const [otherPdf] = await getStorage(app).bucket('demo-tbfitness.appspot.com')
      .file(uploads.find((upload) => upload.path !== signedContract.pdfStoragePath).path).download();
    assert.notEqual(createHash('sha256').update(otherPdf).digest('hex'), signedContract.pdfSha256);
    const deniedDownload = await fetch(`${base}/download-contract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${other.token}` },
      body: JSON.stringify({ contractId: newContractBody.id }),
    });
    assert.equal(deniedDownload.status, 403);
    const deniedRevoke = await fetch(`${base}/revoke-consent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${other.token}` },
      body: JSON.stringify({ consentId: healthConsent.id }),
    });
    assert.equal(deniedRevoke.status, 403);
    const revokeConsent = await fetch(`${base}/revoke-consent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customer.token}` },
      body: JSON.stringify({ consentId: healthConsent.id }),
    });
    assert.equal(revokeConsent.status, 200);
    assert.equal((await revokeConsent.json()).status, 'test_revoked');
    const savedConsents = await fetch(`${base}/my-consents`, {
      headers: { Authorization: `Bearer ${customer.token}` },
    });
    assert.equal(
      (await savedConsents.json()).find((consent) => consent.id === healthConsent.id).status,
      'test_revoked',
    );
    assert.equal((await healthConsent.ref.get()).data().history.length, 2);
    const [pdfAfterRevocation] = await getStorage(app).bucket('demo-tbfitness.appspot.com')
      .file(signedContract.pdfStoragePath).download();
    assert.deepEqual(pdfAfterRevocation, pdfBytes);
    const revokedPrograms = (await (await getMyPrograms(customer.token)).json()).programs;
    assert.equal(revokedPrograms.find((item) => item.id === replacementProgram.id).testHealthConsentStatus, 'test_revoked');
    const revokedAdminList = await fetch(`${base}/list`, { headers: { Authorization: `Bearer ${admin.token}` } });
    const revokedAdminProgram = (await revokedAdminList.json()).find((item) => item.id === replacementProgram.id);
    assert.equal(revokedAdminProgram.testHealthConsentStatus, 'test_revoked');
    const revokedAssessment = await assess(admin.token, {
      trainingProgramId: replacementProgram.id,
      consentRevision: revokedAdminProgram.testHealthConsentRevision,
      outcome: 'cannot_proceed',
    });
    assert.equal(revokedAssessment.status, 200);
    const revokedAssessmentResult = await revokedAssessment.json();
    assert.equal(revokedAssessmentResult.outcome, 'cannot_proceed');
    const revokedRecord = (await healthConsent.ref.get()).data();
    assert.equal(revokedRecord.status, 'test_revoked');
    assert.equal(revokedRecord.testAssessment.consentStatus, 'test_revoked');
    assert.equal(revokedRecord.testAssessmentHistory.length, 1);
    const finalPrograms = (await (await getMyPrograms(customer.token)).json()).programs;
    assert.deepEqual(finalPrograms.find((item) => item.id === replacementProgram.id)
      .testHealthConsentAssessment, revokedAssessmentResult);
    assert.equal((await replacementProgram.get()).data().status, 'pending');
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

after(async () => deleteApp(app));
