import { createHash } from 'crypto';
import { Booking } from '@models/booking/interfaces';
import moment = require('moment-timezone');

const ZONE = 'Europe/Copenhagen';

export function createCalendarFeed(bookings: Booking[], generatedAt: Date): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TBFitness//Booking Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:TBFitness Busy',
  ];
  const stamp = moment.utc(generatedAt).format('YYYYMMDDTHHmmss[Z]');
  for (const booking of bookings) {
    const formatDateTime = (time: Booking['timePeriod']['start']): moment.Moment => {
      if (!time || !/^\d{1,2}$/.test(time.hour) || !/^\d{1,2}$/.test(time.minute)) {
        throw new Error('Booking has an invalid time');
      }
      const local = `${booking.date} ${time.hour.padStart(2, '0')}:${time.minute.padStart(2, '0')}`;
      const parsed = moment.tz(local, 'YYYY-MM-DD HH:mm', true, ZONE);
      if (!parsed.isValid() || parsed.format('YYYY-MM-DD HH:mm') !== local) {
        throw new Error('Booking has an invalid local date or time');
      }
      return parsed;
    };
    if (!booking.id || !booking.timePeriod) {
      throw new Error('Booking is missing an id or time period');
    }
    const start = formatDateTime(booking.timePeriod.start);
    const end = formatDateTime(booking.timePeriod.end);
    if (!end.isAfter(start)) {
      throw new Error('Booking has an invalid duration');
    }
    const id = createHash('sha256').update(booking.id).digest('hex');
    lines.push(
      'BEGIN:VEVENT',
      `UID:${id}@tobiasbastholmfitness.dk`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${start.utc().format('YYYYMMDDTHHmmss[Z]')}`,
      `DTEND:${end.utc().format('YYYYMMDDTHHmmss[Z]')}`,
      'SUMMARY:Busy',
      'TRANSP:OPAQUE',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map((line) => line.replace(/(.{75})(?=.)/g, '$1\r\n ')).join('\r\n') + '\r\n';
}
