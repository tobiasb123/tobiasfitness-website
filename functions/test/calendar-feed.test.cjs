const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  createCalendarFeed,
} = require('../lib/functions/src/modules/booking/common/calendar-feed.common.js');

const booking = {
  id: 'private-id',
  uid: 'private-user',
  firstName: 'PrivateName',
  lastName: 'PrivateSurname',
  email: 'private@example.test',
  phoneNumber: 'private-phone',
  service: 'PrivateService',
  date: '2030-07-01',
  timePeriod: { start: { hour: '09', minute: '30' }, end: { hour: '10', minute: '30' } },
};
const generate = (items) => createCalendarFeed(items, new Date('2030-01-01T00:00:00Z'));
const unfold = (value) => value.replace(/\r\n /g, '');

test('exports anonymous, correctly timed calendar events and stable identifiers', () => {
  const raw = generate([booking]);
  const feed = unfold(raw);
  assert.match(feed, /^BEGIN:VCALENDAR\r\n/);
  assert.match(feed, /\r\nEND:VCALENDAR\r\n$/);
  assert.match(feed, /DTSTART:20300701T073000Z\r\n/);
  assert.match(feed, /DTEND:20300701T083000Z\r\n/);
  assert.match(feed, /SUMMARY:Busy\r\n/);
  for (const secret of [
    'private-id',
    'private-user',
    'PrivateName',
    'PrivateSurname',
    'private@example.test',
    'private-phone',
    'PrivateService',
  ]) {
    assert.ok(!feed.includes(secret), `Feed must not contain ${secret}`);
  }
  assert.ok(raw.split('\r\n').every((line) => Buffer.byteLength(line) <= 75));
  const uid = feed.match(/UID:([^\r\n]+)/)[1];
  const moved = unfold(generate([{ ...booking, date: '2030-01-07' }]));
  assert.ok(moved.includes(`UID:${uid}\r\n`));
  assert.match(moved, /DTSTART:20300107T083000Z\r\n/);
  assert.equal((unfold(generate([])).match(/BEGIN:VEVENT/g) || []).length, 0);
});

test('refuses invalid dates, reversed periods and nonexistent daylight-saving times', () => {
  assert.throws(() => generate([{ ...booking, date: '2030-02-30' }]));
  assert.throws(() =>
    generate([
      {
        ...booking,
        timePeriod: {
          start: { hour: '10', minute: '00' },
          end: { hour: '09', minute: '00' },
        },
      },
    ]),
  );
  assert.throws(() =>
    generate([
      {
        ...booking,
        date: '2030-03-31',
        timePeriod: {
          start: { hour: '02', minute: '30' },
          end: { hour: '04', minute: '00' },
        },
      },
    ]),
  );
});
