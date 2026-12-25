import { initializeApp } from 'firebase-admin/app';
import { setGlobalOptions } from 'firebase-functions/v2';
// @ts-ignore: moment locale module is loaded for side effects only
import 'moment/locale/da';
import moment = require('moment-timezone');

if (process.env.FUNCTIONS_EMULATOR === 'true') {
  const expectedHosts: Record<string, string> = {
    FIREBASE_AUTH_EMULATOR_HOST: '9099',
    FIRESTORE_EMULATOR_HOST: '8080',
    FIREBASE_STORAGE_EMULATOR_HOST: '9199',
  };
  if (process.env.GCLOUD_PROJECT !== 'demo-tbfitness' ||
      Object.entries(expectedHosts).some(([name, port]) =>
        ![`127.0.0.1:${port}`, `localhost:${port}`].includes(process.env[name] ?? ''))) {
    throw new Error('Start alle Firebase-emulatorer sammen med projektet demo-tbfitness.');
  }
}

initializeApp();
setGlobalOptions({ region: 'europe-west1' });

moment.locale('da');
moment.tz.setDefault('Europe/Copenhagen');

import * as admin from './modules/admin';
import * as auth from './modules/auth';
import * as booking from './modules/booking';
import * as contracts from './modules/contracts';
import * as customerPrograms from './modules/customer-programs';
import * as fees from './modules/fees';
import * as pricing from './modules/pricing';
import * as storage from './modules/storage';
import * as training from './modules/training';

exports.admin = admin;
exports.auth = auth;
exports.booking = booking;
exports.contracts = contracts;
exports.customerPrograms = customerPrograms;
exports.fees = fees;
exports.pricing = pricing;
exports.storage = storage;
exports.training = training;
