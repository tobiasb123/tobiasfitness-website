import { HttpsError } from 'firebase-functions/v2/https';

const isLocalEmulator = (host: string | undefined): boolean => {
  const match = /^(?:127\.0\.0\.1|localhost):(\d{1,5})$/.exec(host ?? '');
  if (!match) return false;
  const port = Number(match[1]);
  return port >= 1 && port <= 65535;
};

export function requireFeeDemoEnvironment(env: NodeJS.ProcessEnv): void {
  if (env.FUNCTIONS_EMULATOR !== 'true' || env.GCLOUD_PROJECT !== 'demo-tbfitness' ||
      !isLocalEmulator(env.FIRESTORE_EMULATOR_HOST) || !isLocalEmulator(env.FIREBASE_AUTH_EMULATOR_HOST)) {
    throw new HttpsError('failed-precondition', 'Gebyr- og betalingsdemoen kan kun ændres i det lokale testmiljø');
  }
}
