const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

process.env.FUNCTIONS_EMULATOR = 'true';
process.env.GCLOUD_PROJECT = 'demo-tbfitness';
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
initializeApp({ projectId: 'demo-tbfitness' });

const { sendMail } = require('../lib/functions/src/modules/mail/common/mail.common');

async function main() {
  const subject = `Emulator test ${Date.now()}`;
  global.fetch = () => { throw new Error('External email must not be sent'); };

  await sendMail('test@example.invalid', subject, 'Fictitious message');
  const messages = await getFirestore().collection('emulator-mail').where('subject', '==', subject).get();
  assert.equal(messages.size, 1);
  assert.equal(messages.docs[0].data().to, 'test@example.invalid');
  await messages.docs[0].ref.delete();

  process.env.FIRESTORE_EMULATOR_HOST = 'otherhost:8080';
  await assert.rejects(() => sendMail('test@example.invalid', subject, 'Test'));
  process.env.FUNCTIONS_EMULATOR = 'false';
  await assert.rejects(() => sendMail('test@example.invalid', subject, 'Test'));

  const result = spawnSync(process.execPath, ['-e', "require('./lib/functions/src/index')"], {
    cwd: require('node:path').resolve(__dirname, '..'),
    env: { ...process.env, FUNCTIONS_EMULATOR: 'true', GCLOUD_PROJECT: 'demo-tbfitness',
      FIREBASE_AUTH_EMULATOR_HOST: '', FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080',
      FIREBASE_STORAGE_EMULATOR_HOST: '127.0.0.1:9199' },
    encoding: 'utf8',
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Start alle Firebase-emulatorer/);
  console.log('Emulator mail and isolation checks passed.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
