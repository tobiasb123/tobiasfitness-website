const { test, mock } = require('node:test');
const assert = require('node:assert/strict');

mock.method(require('firebase-admin/firestore'), 'getFirestore', () => ({
  collection: () => ({}),
}));
const factory = require('../lib/functions/src/shared/http/endpoint-factory.shared.js');
mock.method(factory, 'createPublicEndpoint', (handler) => handler);
const common = require('../lib/functions/src/modules/booking/common/booking.common.js');
const getBookings = mock.method(common, 'commonGetBookings', async () => [
  {
    id: 'secret-id',
    uid: 'secret-uid',
    firstName: 'PrivateName',
    service: 'PrivateService',
    date: '2030-07-01',
    timePeriod: { start: { hour: '09', minute: '30' }, end: { hour: '10', minute: '30' } },
  },
]);
const { getCalendarFeed } = require('../lib/functions/src/modules/booking/booking.js');

test('public feed returns calendar content without customer details', async () => {
  const headers = {};
  let body;
  const res = {
    set: (name, value) => {
      headers[name] = value;
    },
    send: (value) => {
      body = value;
    },
  };
  await getCalendarFeed({ method: 'GET' }, res);
  assert.equal(getBookings.mock.callCount(), 1);
  assert.match(headers['Content-Type'], /^text\/calendar/);
  assert.equal(headers['X-Robots-Tag'], 'noindex, nofollow');
  assert.match(body, /SUMMARY:Busy\r\n/);
  assert.doesNotMatch(body, /PrivateName|PrivateService|secret-id|secret-uid/);
});

test('public feed supports HEAD requests without a response body', async () => {
  const headers = {};
  let ended = false;
  const res = {
    set: (name, value) => {
      headers[name] = value;
    },
    end: () => {
      ended = true;
    },
  };
  await getCalendarFeed({ method: 'HEAD' }, res);
  assert.equal(ended, true);
  assert.match(headers['Content-Type'], /^text\/calendar/);
});

test('public feed rejects methods other than GET and HEAD', async () => {
  let status;
  let allow;
  const res = {
    set: (_name, value) => {
      allow = value;
    },
    status: (value) => {
      status = value;
      return { send: () => {} };
    },
  };
  await getCalendarFeed({ method: 'POST' }, res);
  assert.equal(status, 405);
  assert.equal(allow, 'GET, HEAD');
});
