const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const secretPath = path.join(root, 'functions', '.secret.local');
if (!fs.existsSync(secretPath)) {
  fs.writeFileSync(secretPath, 'MAILGUN_API_KEY=local-placeholder-not-a-real-key\n', { flag: 'wx' });
}

const javaDirectory = path.join(root, '.firebase', 'local-java');
const javaExecutable = process.platform === 'win32' ? 'java.exe' : 'java';
if (fs.existsSync(javaDirectory)) {
  const runtime = fs.readdirSync(javaDirectory)
    .map((entry) => path.join(javaDirectory, entry))
    .find((entry) => fs.existsSync(path.join(entry, 'bin', javaExecutable)));
  if (runtime) {
    process.env.JAVA_HOME = runtime;
    process.env.PATH = `${path.join(runtime, 'bin')}${path.delimiter}${process.env.PATH}`;
  }
}

function run(command) {
  const result = spawnSync(command, { cwd: root, env: process.env, shell: true, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run('npm --prefix functions run build');
process.env.CONTRACT_TEST_SIGNING = '1';
run('firebase emulators:start --project demo-tbfitness --only auth,firestore,functions,storage');
