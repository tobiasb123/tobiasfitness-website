const assert = require('node:assert/strict');
const path = require('node:path');
const moment = require('moment-timezone');
const { assertFeeFreeChange } = require(path.join(
  __dirname, '..', 'lib', 'functions', 'src', 'modules', 'booking', 'common', 'booking-fee.common',
));

const now = moment.tz('2027-03-27 12:00', 'YYYY-MM-DD HH:mm', 'Europe/Copenhagen');
const start = now.clone().add(24, 'hours');
assert.equal(assertFeeFreeChange(start, now), 24);
assert.throws(() => assertFeeFreeChange(start.clone().subtract(1, 'millisecond'), now),
  (error) => error.code === 'failed-precondition' && error.message.includes('pt@tbfitness.dk'));
assert.throws(() => assertFeeFreeChange(now, now),
  (error) => error.code === 'failed-precondition');
assert.throws(() => assertFeeFreeChange(moment.invalid(), now),
  (error) => error.code === 'failed-precondition');
console.log('Fee-free change boundary checks passed.');
