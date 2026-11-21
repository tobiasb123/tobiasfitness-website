import { TimePeriod } from './time-period.interface';

export type BookingBlockRecurrence = 'none' | 'weekly' | 'monthly' | 'yearly';

export interface BookingDateBlock {
  date: string;
  timePeriod: TimePeriod | null;
  recurrence?: BookingBlockRecurrence;
}

export interface BookingAvailability {
  blockedDays: number[];
  timePeriods: TimePeriod[];
  dateBlocks: BookingDateBlock[];
}
