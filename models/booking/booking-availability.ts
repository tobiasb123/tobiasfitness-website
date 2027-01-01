import { BookingAvailability, BookingDateBlock, TimePeriod } from './interfaces';
import { BOOKING_TIME_OPTIONS } from './booking-time-options';
import moment from 'moment-timezone';

const parseTime = (value: string): { hour: string; minute: string } => {
  const [hour, minute] = value.split(':');
  return { hour, minute };
};

export const DEFAULT_BLOCKED_DAYS = [3];

export function earliestBookingDate(now?: Date): string {
  return moment.tz(now ?? moment.now(), 'Europe/Copenhagen').add(2, 'days').format('YYYY-MM-DD');
}

export const DEFAULT_BOOKING_AVAILABILITY: BookingAvailability = {
  blockedDays: DEFAULT_BLOCKED_DAYS,
  dateBlocks: [],
  timePeriods: BOOKING_TIME_OPTIONS.map((option) => {
    const [start, end] = option.split(' - ');
    return {
      start: parseTime(start),
      end: parseTime(end),
    };
  }),
};

export function dateBlockMatches(date: string, block: BookingDateBlock): boolean {
  if (date < block.date) return false;
  switch (block.recurrence ?? 'none') {
    case 'weekly':
      return (
        new Date(`${date}T00:00:00Z`).getUTCDay() ===
        new Date(`${block.date}T00:00:00Z`).getUTCDay()
      );
    case 'monthly':
      return date.slice(8) === block.date.slice(8);
    case 'yearly':
      return date.slice(5) === block.date.slice(5);
    case 'none':
      return date === block.date;
  }
}

export function isDateBlocked(
  date: string,
  timePeriod: TimePeriod,
  blocks: BookingDateBlock[],
): boolean {
  return blocks.some(
    (block) =>
      dateBlockMatches(date, block) &&
      (!block.timePeriod || periodsOverlap(timePeriod, block.timePeriod)),
  );
}

export function periodsOverlap(first: TimePeriod, second: TimePeriod): boolean {
  const minutes = (time: TimePeriod['start']) => Number(time.hour) * 60 + Number(time.minute);
  return minutes(first.start) < minutes(second.end) && minutes(first.end) > minutes(second.start);
}
