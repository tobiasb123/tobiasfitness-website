const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');
const { CONTRACT_TEMPLATE } = require('../lib/functions/src/modules/contracts/contract-template');

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';
initializeApp({ projectId: 'demo-tbfitness' });
const firestore = getFirestore();
const auth = getAuth();
const baseUrl = 'http://127.0.0.1:5001/demo-tbfitness/europe-west1';
const marker = `contract-draft-${randomBytes(8).toString('hex')}`;
const userIds = [];
const contractIds = [];
const templateRef = firestore.collection('contractTemplates').doc(CONTRACT_TEMPLATE.id);
const legacyTemplateRef = firestore.collection('contractTemplates').doc('tbfitness-forloebsaftale-v1.2');
const legacyContractRef = firestore.collection('contracts').doc();

async function post(name, token, body = {}) {
  const response = await fetch(`${baseUrl}/contracts-${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

async function createUser(label, isAdmin = false) {
  const email = `${marker}-${label}@example.invalid`;
  const password = 'fictitious-test-password';
  const user = await auth.createUser({ email, password, emailVerified: true });
  userIds.push(user.uid);
  await firestore.collection('users').doc(user.uid).create({
    firstName: 'Fiktiv', lastName: label, email, dateOfBirth: '2000-01-01', admin: isAdmin,
  });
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

async function main() {
  // This suite must only run on a newly started isolated emulator.
  assert.equal((await templateRef.get()).exists, false, 'Use a fresh emulator for template tests');
  assert.equal((await legacyTemplateRef.get()).exists, false, 'Use a fresh emulator for template tests');
  try {
    const legacyTemplate = { version: '1.2', acceptedDocumentText: 'Tidligere skabelon' };
    const legacyContract = { status: 'signed', acceptedDocumentText: 'Tidligere underskrevet tekst' };
    await legacyTemplateRef.create(legacyTemplate);
    await legacyContractRef.create(legacyContract);
    const admin = await createUser('Admin', true);
    const customer = await createUser('Kunde');
    assert.equal((await post('ensureContractTemplate', admin.token)).status, 200);
    const saved = (await templateRef.get()).data();
    assert.equal(saved.version, '1.2');
    assert.equal(saved.status, 'draft');
    assert.equal((await post('ensureContractTemplate', admin.token)).status, 200);
    assert.deepEqual((await templateRef.get()).data(), saved);
    assert.deepEqual((await legacyTemplateRef.get()).data(), legacyTemplate);
    assert.deepEqual((await legacyContractRef.get()).data(), legacyContract);

    await templateRef.update({ status: 'active' });
    assert.equal((await post('ensureContractTemplate', admin.token)).status, 400);
    assert.equal((await templateRef.get()).data().status, 'active');
    await templateRef.update({ status: 'draft' });
    await templateRef.update({ acceptedDocumentText: 'Ændret skabelon' });
    assert.equal((await post('ensureContractTemplate', admin.token)).status, 400);
    assert.equal((await templateRef.get()).data().acceptedDocumentText, 'Ændret skabelon');

    const created = await post('createContract', customer.token, {
      startDate: '2027-01-01', endDate: '2027-02-01', programName: 'Fiktivt forløb',
    });
    assert.equal(created.status, 200, JSON.stringify(created.body));
    contractIds.push(created.body.id);
    assert.equal(created.body.status, 'draft');
    assert.equal(created.body.templateId, CONTRACT_TEMPLATE.id);
    assert.ok(created.body.acceptedDocumentText.includes(CONTRACT_TEMPLATE.sections[14][1]));
    assert.ok(created.body.acceptedDocumentText.includes(`Kontrakt-ID: ${created.body.id}`));
    assert.ok(!created.body.acceptedDocumentText.includes('Ændret skabelon'));

    for (const endpoint of [
      'signContract', 'registerConsent', 'createGuardianInvitation', 'signGuardianContract',
    ]) {
      const result = await post(endpoint, customer.token, {
        contractId: created.body.id, accepted: true, fullName: 'Fiktiv Kunde',
      });
      assert.equal(result.status, 400, JSON.stringify(result.body));
      assert.equal(result.body.error, 'failed-precondition');
    }
    assert.equal((await firestore.collection('contracts').doc(created.body.id).get()).data().status, 'draft');
    assert.equal((await firestore.collection('contractSignatures').doc(created.body.id).get()).exists, false);
    console.log('Contract draft integrity and disabled signature checks passed.');
  } finally {
    await Promise.all(contractIds.map((id) => firestore.collection('contracts').doc(id).delete()));
    await templateRef.delete();
    await legacyTemplateRef.delete();
    await legacyContractRef.delete();
    await Promise.all(userIds.map(async (uid) => {
      await firestore.collection('users').doc(uid).delete();
      await auth.deleteUser(uid);
    }));
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
