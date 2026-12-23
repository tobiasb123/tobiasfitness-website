const assert = require('node:assert/strict');
const path = require('node:path');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

process.env.FUNCTIONS_EMULATOR = 'true';
process.env.GCLOUD_PROJECT = 'demo-tbfitness-test';
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:18080';
initializeApp({ projectId: 'demo-tbfitness-test' });
const firestore = getFirestore();
const build = process.env.SCHEDULE_TEST_BUILD || path.join(__dirname, '..', 'lib');
const { runScheduleTransaction } = require(path.join(
  build, 'functions', 'src', 'modules', 'booking', 'common', 'booking-schedule.common',
));
const originalRunTransaction = firestore.runTransaction;
const originalWarn = console.warn;

const closedTransaction = () => Object.assign(
  new Error('3 INVALID_ARGUMENT: Transaction is invalid or closed.'),
  { code: 3 },
);

async function main() {
  let calls = 0;
  console.warn = () => {};
  firestore.runTransaction = async (callback) => {
    calls++;
    return callback({});
  };
  const result = await runScheduleTransaction(async () => {
    if (calls === 1) throw closedTransaction();
    return 'saved';
  });
  assert.equal(result, 'saved');
  assert.equal(calls, 2);

  calls = 0;
  await assert.rejects(runScheduleTransaction(async () => { throw closedTransaction(); }));
  assert.equal(calls, 3);

  calls = 0;
  process.env.FUNCTIONS_EMULATOR = 'false';
  await assert.rejects(runScheduleTransaction(async () => { throw closedTransaction(); }));
  assert.equal(calls, 1);
  process.env.FUNCTIONS_EMULATOR = 'true';

  calls = 0;
  process.env.GCLOUD_PROJECT = 'production-project';
  await assert.rejects(runScheduleTransaction(async () => { throw closedTransaction(); }));
  assert.equal(calls, 1);
  process.env.GCLOUD_PROJECT = 'demo-tbfitness-test';

  calls = 0;
  process.env.FIRESTORE_EMULATOR_HOST = 'firestore.example.invalid:8080';
  await assert.rejects(runScheduleTransaction(async () => { throw closedTransaction(); }));
  assert.equal(calls, 1);
  process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:18080';

  calls = 0;
  const otherError = Object.assign(new Error('Invalid booking'), { code: 3 });
  await assert.rejects(runScheduleTransaction(async () => { throw otherError; }),
    (error) => error === otherError);
  assert.equal(calls, 1);

  calls = 0;
  const commitError = closedTransaction();
  firestore.runTransaction = async (callback) => {
    calls++;
    await callback({});
    throw commitError;
  };
  await assert.rejects(runScheduleTransaction(async () => 'saved'), (error) => error === commitError);
  assert.equal(calls, 1);
  console.log('Schedule transaction retry checks passed.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => {
  firestore.runTransaction = originalRunTransaction;
  console.warn = originalWarn;
});
