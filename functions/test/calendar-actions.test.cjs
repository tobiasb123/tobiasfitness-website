const { test, mock, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const data = new Map();
const collection = (name) => ({
  doc: (id) => ({
    id,
    name,
    get: async () => ({ exists: data.has(id), data: () => data.get(id) }),
  }),
  where: (_field, _operator, date) => ({ name, date, query: true }),
});
const firestore = {
  collection,
  runTransaction: async (callback) => {
    const writes = [];
    const tx = {
      get: async (ref) =>
        ref.query
          ? {
              docs: [...data.entries()]
                .filter(([, value]) => value.date === ref.date)
                .map(([id, value]) => ({ id, data: () => value })),
            }
          : { id: ref.id, exists: data.has(ref.id), data: () => data.get(ref.id) },
      set: () => {},
      update: (ref, fields) =>
        writes.push(() => data.set(ref.id, { ...data.get(ref.id), ...fields })),
      delete: (ref) => writes.push(() => data.delete(ref.id)),
    };
    const result = await callback(tx);
    writes.forEach((write) => write());
    return result;
  },
};
mock.method(require('firebase-admin/firestore'), 'getFirestore', () => firestore);
const factory = require('../lib/functions/src/shared/http/endpoint-factory.shared.js');
mock.method(factory, 'createAdminEndpoint', (handler) => handler);
const mail = require('../lib/functions/src/modules/mail/common/mail.common.js');
const sendMail = mock.method(mail, 'sendMail', async () => {});
const {
  rescheduleCalendarBooking,
  cancelCalendarBooking,
} = require('../lib/functions/src/modules/admin/admin.js');
const period = (start, end) => ({
  start: { hour: start.slice(0, 2), minute: start.slice(3) },
  end: { hour: end.slice(0, 2), minute: end.slice(3) },
});
const booking = {
  uid: 'user',
  firstName: 'Anna',
  lastName: 'Test',
  email: 'a@example.com',
  phoneNumber: '',
  service: 'Training',
  date: '2030-01-07',
  timePeriod: period('09:00', '10:00'),
};
const request = () => ({
  body: {
    id: 'one',
    expected: { date: booking.date, timePeriod: booking.timePeriod },
  },
});
const response = () => ({ json: mock.fn() });
beforeEach(() => {
  data.clear();
  data.set('one', booking);
  sendMail.mock.resetCalls();
  sendMail.mock.mockImplementation(async () => {});
});

test('rescheduling returns the saved booking and warns when email fails', async () => {
  sendMail.mock.mockImplementation(async () => {
    throw new Error('mail failed');
  });
  const req = request();
  req.body.date = '2030-01-08';
  req.body.timePeriod = period('11:00', '12:00');
  const res = response();
  const log = mock.method(console, 'error', () => {});
  await rescheduleCalendarBooking(req, res);
  log.mock.restore();
  assert.equal(data.get('one').date, req.body.date);
  assert.equal(res.json.mock.calls[0].arguments[0].notificationSent, false);
  assert.equal(res.json.mock.calls[0].arguments[0].booking.date, req.body.date);
});

test('cancellation rejects stale details, then deletes and notifies', async () => {
  const req = request();
  req.body.expected.date = '2030-01-06';
  await assert.rejects(cancelCalendarBooking(req, response()), /ændret/);
  assert.equal(data.has('one'), true);
  const res = response();
  await cancelCalendarBooking(request(), res);
  assert.equal(data.has('one'), false);
  assert.equal(sendMail.mock.callCount(), 1);
  const html = sendMail.mock.calls[0].arguments[2];
  assert.match(html, /Booking aflyst/);
  assert.match(html, /Din booking er blevet aflyst/);
  assert.match(html, /07-01-2030/);
  assert.match(html, /kl\. 09:00 - 10:00/);
  assert.equal(res.json.mock.calls[0].arguments[0].notificationSent, true);
});

test('rescheduling sends the styled notification with the updated date and time', async () => {
  const req = request();
  req.body.date = '2030-01-08';
  req.body.timePeriod = period('11:00', '12:00');
  const res = response();
  await rescheduleCalendarBooking(req, res);
  const html = sendMail.mock.calls[0].arguments[2];
  assert.match(html, /Booking ændret/);
  assert.match(html, /08-01-2030/);
  assert.match(html, /kl\. 11:00 - 12:00/);
  assert.equal(res.json.mock.calls[0].arguments[0].notificationSent, true);
});
