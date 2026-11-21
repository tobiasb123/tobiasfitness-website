const { test, mock, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const firestore = { collection: () => ({}) };
mock.method(require('firebase-admin/firestore'), 'getFirestore', () => firestore);
mock.method(require('firebase-admin/auth'), 'getAuth', () => ({
  getUser: async () => ({ email: 'account@example.test' }),
}));
const factory = require('../lib/functions/src/shared/http/endpoint-factory.shared.js');
mock.method(factory, 'createAdminEndpoint', (handler) => handler);
const users = require('../lib/functions/src/modules/auth/common/auth.common.js');
mock.method(users, 'getUser', async () => ({
  firstName: 'Anna',
  lastName: 'Test',
  email: 'stale@example.test',
  phoneNumber: '12345678',
}));
const common = require('../lib/functions/src/modules/booking/common/booking.common.js');
mock.method(common, 'commonGetServices', async () => [{ id: 'training', title: 'Træning' }]);
const schedule = require('../lib/functions/src/modules/booking/common/booking-schedule.common.js');
const create = mock.method(schedule, 'createScheduledBooking', async () => ({ id: 'new-id' }));
const mail = require('../lib/functions/src/modules/mail/common/mail.common.js');
const sendMail = mock.method(mail, 'sendMail', async () => {});
const { createCalendarBooking } = require('../lib/functions/src/modules/admin/admin.js');

const request = () => ({
  body: {
    uid: 'user',
    date: '2099-01-08',
    start: '11:30',
    durationMinutes: 60,
    serviceId: 'training',
  },
});
const response = () => ({ json: mock.fn() });
beforeEach(() => {
  create.mock.resetCalls();
  create.mock.mockImplementation(async () => ({ id: 'new-id' }));
  sendMail.mock.resetCalls();
  sendMail.mock.mockImplementation(async () => {});
});

test('creates a future booking with trusted customer data and notifies the customer', async () => {
  const res = response();
  const req = request();
  req.body.start = '11:37';
  await createCalendarBooking(req, res);
  const saved = create.mock.calls[0].arguments[0];
  assert.equal(saved.uid, 'user');
  assert.equal(saved.email, 'account@example.test');
  assert.deepEqual(saved.timePeriod, {
    start: { hour: '11', minute: '37' },
    end: { hour: '12', minute: '37' },
  });
  assert.equal(sendMail.mock.calls[0].arguments[0], saved.email);
  const html = sendMail.mock.calls[0].arguments[2];
  assert.match(html, /Booking bekræftet/);
  assert.match(html, /Hej Anna Test/);
  assert.match(html, /08-01-2099/);
  assert.match(html, /kl\. 11:37 - 12:37/);
  assert.match(html, /Gå til kontooversigt/);
  assert.equal(res.json.mock.calls[0].arguments[0].booking.id, 'new-id');
  assert.equal(res.json.mock.calls[0].arguments[0].notificationSent, true);
});

test('calendar email escapes customer data and labels each action', () => {
  const { calendarBookingMail } = require('../lib/functions/src/modules/booking/common/calendar-booking-mail.common.js');
  const booking = {
    firstName: '<Anna>',
    lastName: "O'Brien",
    date: '2099-01-08',
    timePeriod: { start: { hour: '9', minute: '0' }, end: { hour: '10', minute: '0' } },
    service: 'A & B',
  };
  for (const [action, title] of [
    ['created', 'Booking bekræftet'],
    ['rescheduled', 'Booking ændret'],
    ['cancelled', 'Booking aflyst'],
  ]) {
    const html = calendarBookingMail(booking, action);
    assert.match(html, new RegExp(title));
    assert.match(html, /&lt;Anna&gt; O&#39;Brien/);
    assert.match(html, /A &amp; B/);
    assert.match(html, /kl\. 09:00 - 10:00/);
    assert.match(html, /https:\/\/tbfitness\.dk\/Tobias_Bastholm_Fitness_Logo\.png/);
    assert.equal(html.includes('Gå til kontooversigt'), action !== 'cancelled');
  }
});

test('allows each admin duration independently of customer booking periods', async () => {
  for (const [duration, end] of [[30, '12:00'], [60, '12:30'], [90, '13:00'], [120, '13:30']]) {
    const req = request();
    req.body.durationMinutes = duration;
    await createCalendarBooking(req, response());
    const saved = create.mock.calls.at(-1).arguments[0];
    assert.equal(`${saved.timePeriod.end.hour}:${saved.timePeriod.end.minute}`, end);
  }
});

test('rejects invalid durations, missing services, past times and conflicts without sending mail', async () => {
  for (const changes of [
    { durationMinutes: 45 },
    { serviceId: 'missing' },
    { date: '2000-01-08' },
    { date: '2099-02-30' },
    { start: '23:30' },
  ]) {
    const req = request();
    Object.assign(req.body, changes);
    await assert.rejects(createCalendarBooking(req, response()));
  }
  assert.equal(create.mock.callCount(), 0);
  create.mock.mockImplementation(async () => {
    throw new Error('overlap');
  });
  await assert.rejects(createCalendarBooking(request(), response()), /overlap/);
  assert.equal(sendMail.mock.callCount(), 0);
});

test('reports email failure without losing an already created booking', async () => {
  sendMail.mock.mockImplementation(async () => {
    throw new Error('mail failed');
  });
  const log = mock.method(console, 'error', () => {});
  const res = response();
  try {
    await createCalendarBooking(request(), res);
    assert.equal(create.mock.callCount(), 1);
    assert.equal(res.json.mock.calls[0].arguments[0].notificationSent, false);
  } finally {
    log.mock.restore();
  }
});
