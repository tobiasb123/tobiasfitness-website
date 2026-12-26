const isLoopbackEmulator = (host: string | undefined): boolean =>
  /^(127\.0\.0\.1|localhost):\d+$/.test(host ?? '');

export const isTestSigningEnabled = (): boolean =>
  process.env.CONTRACT_TEST_SIGNING === '1' &&
  process.env.GCLOUD_PROJECT === 'demo-tbfitness' &&
  isLoopbackEmulator(process.env.FIREBASE_AUTH_EMULATOR_HOST) &&
  isLoopbackEmulator(process.env.FIRESTORE_EMULATOR_HOST) &&
  isLoopbackEmulator(process.env.FIREBASE_STORAGE_EMULATOR_HOST);
