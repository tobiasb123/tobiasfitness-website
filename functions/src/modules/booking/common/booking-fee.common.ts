import { HttpsError } from 'firebase-functions/v2/https';
import moment = require('moment-timezone');

export function assertFeeFreeChange(start: moment.Moment, now: moment.Moment): number {
  if (!start.isValid() || !now.isValid() || start.isSameOrBefore(now)) {
    throw new HttpsError('failed-precondition', 'En påbegyndt eller tidligere booking kan ikke ændres');
  }
  const hoursUntilStart = start.diff(now, 'hours', true);
  if (hoursUntilStart < 24) {
    throw new HttpsError(
      'failed-precondition',
      'Afbud eller ombooking mindre end 24 timer før træning kan ikke håndteres online endnu. Kontakt pt@tbfitness.dk.',
    );
  }
  return hoursUntilStart;
}
