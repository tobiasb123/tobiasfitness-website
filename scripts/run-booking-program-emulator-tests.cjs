const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const firestoreHost = '127.0.0.1:18080';
const authHost = '127.0.0.1:19099';
const storageHost = '127.0.0.1:19199';
const env = {
  ...process.env,
  GCLOUD_PROJECT: 'demo-tbfitness',
  FIRESTORE_EMULATOR_HOST: firestoreHost,
  FIREBASE_AUTH_EMULATOR_HOST: authHost,
  FIREBASE_STORAGE_EMULATOR_HOST: storageHost,
  BOOKING_TEST_BUILD: path.join(root, 'functions', 'lib'),
  BOOKING_TEST_FIRESTORE_HOST: firestoreHost,
  BOOKING_TEST_AUTH_HOST: authHost,
};

const javaDirectory = path.join(root, '.firebase', 'local-java');
if (fs.existsSync(javaDirectory)) {
  const javaExecutable = process.platform === 'win32' ? 'java.exe' : 'java';
  const runtime = fs.readdirSync(javaDirectory)
    .map((entry) => path.join(javaDirectory, entry))
    .find((entry) => fs.existsSync(path.join(entry, 'bin', javaExecutable)));
  if (runtime) {
    env.JAVA_HOME = runtime;
    env.PATH = `${path.join(runtime, 'bin')}${path.delimiter}${env.PATH}`;
  }
}

function runShell(command) {
  const result = spawnSync(command, {
    cwd: root,
    env,
    shell: true,
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

if (process.argv.includes('--inside-emulators')) {
  env.CUSTOMER_PROGRAM_TEST = '1';
  env.BOOKING_REVIEW_TEST = '1';
  env.CONTRACT_TEST_SIGNING = '1';
  env.BOOKING_PRICE_TEST = '1';
  env.FUNCTIONS_EMULATOR = 'true';
  const result = spawnSync(process.execPath, [
    '--test',
    '--test-concurrency=1',
    'functions/test/pending-program-booking-review.test.cjs',
    'functions/test/emulator-booking-review.test.cjs',
    'functions/test/emulator-booking-price.test.cjs',
    'functions/test/emulator-customer-program.test.cjs',
    'functions/test/emulator-guardian-signing.test.cjs',
  ], { cwd: root, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} else {
  const buildStatus = runShell('npm --prefix functions run build');
  if (buildStatus !== 0) {
    process.exitCode = buildStatus;
  } else {
    process.exitCode = runShell(
      'firebase emulators:exec --only auth,firestore,storage --project demo-tbfitness ' +
      '--config firebase.booking-test.json ' +
      '"node scripts/run-booking-program-emulator-tests.cjs --inside-emulators"',
    );
  }
}
