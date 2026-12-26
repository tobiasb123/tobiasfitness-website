import { HttpsError } from 'firebase-functions/v2/https';
import moment = require('moment-timezone');

const isLoopbackEmulator = (host: string | undefined): boolean =>
  /^(127\.0\.0\.1|localhost):\d+$/.test(host ?? '');

export const isTestSigningEnabled = (): boolean =>
  process.env.CONTRACT_TEST_SIGNING === '1' &&
  process.env.GCLOUD_PROJECT === 'demo-tbfitness' &&
  isLoopbackEmulator(process.env.FIREBASE_AUTH_EMULATOR_HOST) &&
  isLoopbackEmulator(process.env.FIRESTORE_EMULATOR_HOST) &&
  isLoopbackEmulator(process.env.FIREBASE_STORAGE_EMULATOR_HOST);

export const isCalendarDate = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

export const isMinor = (birthDate: unknown): boolean => {
  if (!isCalendarDate(birthDate)) {
    throw new HttpsError('failed-precondition', 'En gyldig fødselsdato er påkrævet');
  }
  const today = moment().tz('Europe/Copenhagen').format('YYYY-MM-DD');
  if (birthDate > today) throw new HttpsError('failed-precondition', 'Fødselsdatoen kan ikke ligge i fremtiden');
  const age = Number(today.slice(0, 4)) - Number(birthDate.slice(0, 4)) -
    (today.slice(5) < birthDate.slice(5) ? 1 : 0);
  return age < 18;
};
