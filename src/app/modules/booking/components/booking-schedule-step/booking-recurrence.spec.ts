import { dateBlockMatches, earliestBookingDate, isDateBlocked } from '@models/booking/booking-availability';
import { BookingDateBlock } from '@models/booking/interfaces';

describe('booking date block recurrence', () => {
  it('uses the Danish calendar date, not 48 elapsed hours, including around midnight and daylight saving', () => {
    expect(earliestBookingDate(new Date('2027-01-01T13:00:00Z'))).toBe('2027-01-03');
    expect(earliestBookingDate(new Date('2027-01-01T23:30:00Z'))).toBe('2027-01-04');
    expect(earliestBookingDate(new Date('2027-03-27T13:00:00Z'))).toBe('2027-03-29');
  });

  const block = (date: string, recurrence: BookingDateBlock['recurrence']): BookingDateBlock => ({
    date,
    recurrence,
    timePeriod: null,
  });

  it('matches only on or after the start, using calendar days rather than elapsed hours', () => {
    expect(dateBlockMatches('2027-03-07', block('2027-03-14', 'weekly'))).toBe(false);
    expect(dateBlockMatches('2027-03-21', block('2027-03-14', 'weekly'))).toBe(true);
    expect(dateBlockMatches('2027-03-22', block('2027-03-14', 'weekly'))).toBe(false);
    expect(dateBlockMatches('2028-03-31', block('2028-01-31', 'monthly'))).toBe(true);
    expect(dateBlockMatches('2028-02-29', block('2028-01-31', 'monthly'))).toBe(false);
    expect(dateBlockMatches('2029-02-28', block('2028-02-29', 'yearly'))).toBe(false);
    expect(dateBlockMatches('2032-02-29', block('2028-02-29', 'yearly'))).toBe(true);
    expect(dateBlockMatches('2028-03-01', block('2028-02-29', undefined))).toBe(false);
  });

  it('applies recurring time blocks only to overlapping booking slots', () => {
    const blocks: BookingDateBlock[] = [
      {
        date: '2030-01-01',
        recurrence: 'weekly',
        timePeriod: { start: { hour: '09', minute: '30' }, end: { hour: '10', minute: '00' } },
      },
    ];
    expect(
      isDateBlocked(
        '2030-01-08',
        {
          start: { hour: '09', minute: '00' },
          end: { hour: '09', minute: '45' },
        },
        blocks,
      ),
    ).toBe(true);
    expect(
      isDateBlocked(
        '2030-01-08',
        {
          start: { hour: '10', minute: '00' },
          end: { hour: '11', minute: '00' },
        },
        blocks,
      ),
    ).toBe(false);
    expect(
      isDateBlocked(
        '2030-01-09',
        {
          start: { hour: '09', minute: '00' },
          end: { hour: '10', minute: '00' },
        },
        blocks,
      ),
    ).toBe(false);
  });
});
