const { test, mock, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const data = new Map();
let nextId = 0;
const collection = (name) => ({
  doc: (id = `new-${++nextId}`) => ({ name, id }),
  where: (_field, _operator, date) => ({ name, date, query: true }),
});
const firestore = {
  collection,
  runTransaction: async (callback) => {
    const writes = [];
    const tx = {
      get: async (ref) => {
        if (ref.query) {
          return {
            docs: [...data.entries()]
              .filter(([, value]) => value.date === ref.date)
              .map(([id, value]) => ({ id, data: () => value })),
          };
        }
        const value = ref.name === 'bookings' ? data.get(ref.id) : undefined;
        return { exists: !!value, id: ref.id, data: () => value };
      },
      set: () => {},
      create: (ref, value) => writes.push(() => data.set(ref.id, value)),
      update: (ref, value) =>
        writes.push(() => data.set(ref.id, { ...data.get(ref.id), ...value })),
    };
    const result = await callback(tx);
    writes.forEach((write) => write());
    return result;
  },
};
mock.method(require('firebase-admin/firestore'), 'getFirestore', () => firestore);
const {
  createScheduledBooking,
  updateScheduledBooking,
  validBookingSlot,
} = require('../lib/functions/src/modules/booking/common/booking-schedule.common.js');
const period = (start, end) => ({
  start: { hour: start.slice(0, 2), minute: start.slice(3) },
  end: { hour: end.slice(0, 2), minute: end.slice(3) },
});
const booking = (id, date, timePeriod) => ({
  id,
  date,
  timePeriod,
  uid: 'user',
  firstName: 'Anna',
  lastName: 'Test',
  email: 'a@example.com',
  phoneNumber: '',
  service: 'Training',
});

beforeEach(() => data.clear());

test('rejects invalid slots and overlapping creation but allows adjacent slots', async () => {
  assert.equal(validBookingSlot('2030-02-30', period('09:00', '10:00')), false);
  assert.equal(validBookingSlot('2030-01-07', period('10:00', '09:00')), false);
  const first = booking('one', '2030-01-07', period('09:30', '10:30'));
  data.set(first.id, first);
  await assert.rejects(
    createScheduledBooking(booking('new', first.date, period('10:00', '11:00'))),
    /ikke tilgængeligt/,
  );
  assert.equal(data.size, 1);
  await createScheduledBooking(booking('new', first.date, period('10:30', '11:30')));
  assert.equal(data.size, 2);
});

test('moves only into unoccupied intervals and rejects stale edits', async () => {
  const first = booking('one', '2030-01-07', period('09:00', '10:00'));
  const other = booking('two', '2030-01-08', period('12:00', '13:00'));
  data.set(first.id, first);
  data.set(other.id, other);
  const expected = { date: first.date, timePeriod: first.timePeriod };
  await assert.rejects(
    updateScheduledBooking(
      { ...first, date: other.date, timePeriod: period('11:30', '12:30') },
      expected,
    ),
    /overlapper/,
  );
  assert.equal(data.get('one').date, first.date);
  await updateScheduledBooking(
    { ...first, date: other.date, timePeriod: period('13:00', '14:00') },
    expected,
  );
  assert.equal(data.get('one').date, other.date);
  await assert.rejects(updateScheduledBooking(first, expected), /ændret/);
});
