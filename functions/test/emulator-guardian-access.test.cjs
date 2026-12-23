const assert = require('node:assert/strict');
const { createHash, randomBytes } = require('node:crypto');
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';
initializeApp({ projectId: 'demo-tbfitness' });
const firestore = getFirestore();
const auth = getAuth();
const endpoint = 'http://127.0.0.1:5001/demo-tbfitness/europe-west1/contracts-getGuardianContract';
const marker = `guardian-test-${Date.now()}-${randomBytes(4).toString('hex')}`;
const password = 'fictitious-test-password';
const userIds = [];
const contractRef = firestore.collection('contracts').doc();
const invitationRef = firestore.collection('contractInvitations').doc();
const token = randomBytes(32).toString('hex');
const contractText = 'Fiktiv aftale uden kundeoplysninger';

async function createUser(label, emailVerified) {
  const email = `${marker}-${label}@example.invalid`;
  const user = await auth.createUser({ email, password, emailVerified });
  userIds.push(user.uid);
  const response = await fetch(
    'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    },
  );
  assert.equal(response.status, 200);
  const result = await response.json();
  return { email, idToken: result.idToken };
}

async function request(idToken, invitationToken = token, method = 'POST') {
  const headers = { 'Content-Type': 'application/json' };
  if (idToken) headers.Authorization = `Bearer ${idToken}`;
  const response = await fetch(endpoint, {
    method,
    headers,
    ...(method === 'POST' ? { body: JSON.stringify({ token: invitationToken }) } : {}),
  });
  return { status: response.status, body: await response.json(), headers: response.headers };
}

async function main() {
  try {
    const guardian = await createUser('guardian', true);
    const wrongUser = await createUser('other', true);
    const unverified = await createUser('unverified', false);
    await contractRef.create({ customerId: marker, acceptedDocumentText: contractText });
    await invitationRef.create({
      customerId: marker,
      contractId: contractRef.id,
      guardianName: 'Fiktiv Værge',
      guardianEmail: guardian.email.toUpperCase(),
      tokenHash: createHash('sha256').update(token).digest('hex'),
      status: 'pending',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });

    assert.equal((await request()).status, 401);
    assert.equal((await request(guardian.idToken, token, 'GET')).status, 400);
    assert.equal((await request(unverified.idToken)).status, 400);
    const forbidden = await request(wrongUser.idToken);
    assert.equal(forbidden.status, 403);
    assert.equal(JSON.stringify(forbidden.body).includes(contractText), false);
    assert.equal((await request(guardian.idToken, 'invalid')).status, 404);
    const allowed = await request(guardian.idToken);
    assert.equal(allowed.status, 200);
    assert.equal(allowed.body.contractText, contractText);
    assert.equal(allowed.headers.get('cache-control'), 'no-store');
    await invitationRef.update({ expiresAt: new Date(Date.now() - 1000).toISOString() });
    assert.equal((await request(guardian.idToken)).status, 400);
    await invitationRef.update({ expiresAt: 'invalid' });
    assert.equal((await request(guardian.idToken)).status, 400);
    await invitationRef.update({ expiresAt: new Date(Date.now() + 60_000).toISOString(), status: 'signed' });
    assert.equal((await request(guardian.idToken)).status, 400);
    console.log('Guardian contract access checks passed.');
  } finally {
    await invitationRef.delete();
    await contractRef.delete();
    await Promise.all(userIds.map((uid) => auth.deleteUser(uid)));
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
