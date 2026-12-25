const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');

if (process.env.PRICING_EMULATOR_TEST !== '1') {
  throw new Error('Set PRICING_EMULATOR_TEST=1 to run this test against the local demo emulator.');
}
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = 'demo-tbfitness';
const app = initializeApp({ projectId: 'demo-tbfitness' });
const auth = getAuth(app);
const db = getFirestore(app);
const root = path.resolve(__dirname, process.env.FUNCTIONS_TEST_BUILD || '../lib');
const { createQuote, getQuotes } = require(path.join(root, 'functions/src/modules/pricing/pricing.js'));

test('only admins create server-calculated drafts and direct Firestore access is denied', async () => {
  const users = [];
  let quoteId;
  const server = express()
    .use(express.json())
    .use('/create', createQuote)
    .use('/list', getQuotes)
    .listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const password = 'fictitious-test-password';
  async function createUser(admin) {
    const email = `pricing-${crypto.randomUUID()}@example.invalid`;
    const user = await auth.createUser({ email, password });
    users.push(user.uid);
    await db.collection('users').doc(user.uid).create({ email, admin });
    const response = await fetch(
      'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: true }),
      },
    );
    assert.equal(response.status, 200);
    return { uid: user.uid, token: (await response.json()).idToken };
  }
  async function request(url, token, body) {
    return fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  }
  try {
    const admin = await createUser(true);
    const customer = await createUser(false);
    const input = {
      customerId: customer.uid, months: 3, sessionsPerWeek: 2, discountBasisPoints: 1250, totalPriceOre: 1,
    };
    assert.equal((await request(`${base}/create`, customer.token, input)).status, 403);
    const created = await request(`${base}/create`, admin.token, input);
    assert.equal(created.status, 200);
    const quote = await created.json();
    quoteId = quote.id;
    assert.equal(quote.totalPriceOre, 945000);
    assert.equal(quote.hourlyPriceOre, 39375);
    assert.equal(quote.status, 'draft');
    assert.equal((await db.collection('programPriceQuotes').doc(quoteId).get()).data().createdBy, admin.uid);
    assert.equal((await request(`${base}/list`, customer.token)).status, 403);
    const list = await request(`${base}/list`, admin.token);
    assert.equal(list.status, 200);
    assert.ok((await list.json()).some((item) => item.id === quoteId));
    const direct = await request(
      `http://127.0.0.1:8080/v1/projects/demo-tbfitness/databases/(default)/documents/programPriceQuotes/${quoteId}`,
      customer.token,
    );
    assert.equal(direct.status, 403);
  } finally {
    if (quoteId) await db.collection('programPriceQuotes').doc(quoteId).delete();
    for (const uid of users) {
      await db.collection('users').doc(uid).delete();
      await auth.deleteUser(uid);
    }
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await deleteApp(app);
  }
});
