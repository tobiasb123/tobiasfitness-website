import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { ContactFunctionsService } from '../../../contact/services/contact-functions/contact-functions.service';
import { ToastService } from '../../../core/services/toast/toast.service';
import { AdminFunctionsService } from '../../services/admin-functions.service';
import { BookingAvailabilityComponent } from './booking-availability.component';

describe('BookingAvailabilityComponent date blocks', () => {
  it('moves the today marker at local midnight and clears its timer on destroy', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2030, 0, 14, 23, 59));
    try {
      TestBed.configureTestingModule({
        imports: [BookingAvailabilityComponent],
        providers: [
          {
            provide: ContactFunctionsService,
            useValue: {
              getBookingAvailability: vi.fn().mockResolvedValue({
                blockedDays: [],
                timePeriods: [],
                dateBlocks: [],
              }),
            },
          },
          { provide: AdminFunctionsService, useValue: { setBookingAvailability: vi.fn() } },
          { provide: ToastService, useValue: { open: vi.fn() } },
        ],
      });
      const fixture = TestBed.createComponent(BookingAvailabilityComponent);
      fixture.detectChanges();
      await Promise.resolve();
      fixture.detectChanges();
      const today = (): HTMLButtonElement =>
        fixture.nativeElement.querySelector('[aria-current="date"]');
      expect(today().textContent).toContain('14');
      await vi.advanceTimersByTimeAsync(60_000);
      fixture.detectChanges();
      expect(today().textContent).toContain('15');
      fixture.destroy();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('highlights recurring and one-off blocks and updates when blocks are removed', async () => {
    TestBed.configureTestingModule({
      imports: [BookingAvailabilityComponent],
      providers: [
        {
          provide: ContactFunctionsService,
          useValue: {
            getBookingAvailability: vi.fn().mockResolvedValue({
              blockedDays: [],
              timePeriods: [],
              dateBlocks: [
                {
                  date: '2030-01-07',
                  recurrence: 'weekly',
                  timePeriod: {
                    start: { hour: '09', minute: '00' },
                    end: { hour: '10', minute: '00' },
                  },
                },
                { date: '2030-01-14', timePeriod: null },
                { date: '2030-01-09', recurrence: 'monthly', timePeriod: null },
              ],
            }),
          },
        },
        { provide: AdminFunctionsService, useValue: { setBookingAvailability: vi.fn() } },
        { provide: ToastService, useValue: { open: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(BookingAvailabilityComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const component = fixture.componentInstance;
    fixture.detectChanges();
    const today = component.calendarDays().find((item) => item.isToday);
    expect(today).toBeDefined();
    const todayButton = fixture.nativeElement.querySelector(
      '[aria-current="date"]',
    ) as HTMLButtonElement;
    expect(todayButton.classList.contains('today')).toBe(true);
    expect(todayButton.getAttribute('aria-label')).toContain('i dag');
    expect(todayButton.querySelector('.today-marker')?.textContent).toBe('I dag');
    if (!today) throw new Error('Expected today in the current month');
    component.dateBlocks.update((blocks) => [...blocks, { date: today.value, timePeriod: null }]);
    todayButton.click();
    fixture.detectChanges();
    expect(todayButton.classList.contains('blocked-day')).toBe(true);
    expect(todayButton.classList.contains('selected')).toBe(true);
    expect(todayButton.classList.contains('today')).toBe(true);
    component.removeDateBlock(3);
    component.toggleDate(today.value);
    component.calendarMonth.set(new Date(2030, 0, 1));
    fixture.detectChanges();
    const day = (number: number): HTMLButtonElement =>
      fixture.nativeElement.querySelectorAll('.calendar-day')[number - 1];
    expect(day(1).classList.contains('blocked-period')).toBe(false);
    expect(day(7).classList.contains('blocked-period')).toBe(true);
    expect(day(21).getAttribute('aria-label')).toContain('tidsrum blokeret');
    expect(day(14).classList.contains('blocked-day')).toBe(true);
    expect(day(14).getAttribute('aria-label')).toContain('hele dagen blokeret');
    day(14).click();
    fixture.detectChanges();
    expect(day(14).classList.contains('selected')).toBe(true);
    expect(day(14).querySelector('.block-marker')?.textContent).toBe('H');
    component.removeDateBlock(1);
    fixture.detectChanges();
    expect(day(14).classList.contains('blocked-period')).toBe(true);
    component.changeMonth(1);
    fixture.detectChanges();
    expect(day(9).classList.contains('blocked-day')).toBe(true);
    fixture.destroy();
  });

  it('preserves existing blocks, selects multiple dates across months, and saves recurring time blocks', async () => {
    const setBookingAvailability = vi.fn().mockResolvedValue(undefined);
    const toast = { open: vi.fn() };
    TestBed.configureTestingModule({
      imports: [BookingAvailabilityComponent],
      providers: [
        {
          provide: ContactFunctionsService,
          useValue: {
            getBookingAvailability: vi.fn().mockResolvedValue({
              blockedDays: [3],
              timePeriods: [],
              dateBlocks: [{ date: '2030-01-10', timePeriod: null }],
            }),
          },
        },
        { provide: AdminFunctionsService, useValue: { setBookingAvailability } },
        { provide: ToastService, useValue: toast },
      ],
    });
    const fixture = TestBed.createComponent(BookingAvailabilityComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    expect(component.dateBlocks()).toEqual([
      { date: '1970-01-07', timePeriod: null, recurrence: 'weekly' },
      { date: '2030-01-10', timePeriod: null },
    ]);

    component.toggleDate('2030-01-11');
    component.recurrence.set('weekly');
    component.blockMode.set('period');
    component.blockStart.set('09:30');
    component.blockEnd.set('10:30');
    component.addDateBlocks();
    fixture.detectChanges();
    const newBlock = fixture.nativeElement.querySelectorAll(
      '#date-blocks-heading ~ .period-list .period-row',
    )[2] as HTMLElement;
    expect(newBlock.textContent).toContain('fredag · 09:30–10:30 · Hver uge');
    expect(newBlock.textContent).not.toContain('2030');
    expect(newBlock.querySelector('button')?.getAttribute('aria-label')).toContain('fredag');
    expect(
      component.blockLabel({ date: '2030-01-11', timePeriod: null, recurrence: 'monthly' }),
    ).toContain('11. januar 2030');
    component.removeDateBlock(2);
    component.blockStart.set('');
    component.blockEnd.set('');

    fixture.detectChanges();
    const first = fixture.nativeElement.querySelector('.calendar-day') as HTMLButtonElement;
    first.click();
    component.changeMonth(1);
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('.calendar-day') as HTMLButtonElement).click();
    expect(component.selectedDates()).toHaveLength(2);
    component.blockMode.set('period');
    component.recurrence.set('monthly');
    component.addDateBlocks();
    expect(toast.open).toHaveBeenCalledWith('Kontrollér det blokerede tidsrum.', 'error');
    expect(component.dateBlocks()).toHaveLength(2);
    component.blockStart.set('09:30');
    component.blockEnd.set('10:30');
    const selected = component.selectedDates();
    await component.saveAvailability();
    expect(setBookingAvailability).not.toHaveBeenCalled();
    component.addDateBlocks();
    expect(component.selectedDates()).toEqual([]);
    await component.saveAvailability();
    expect(setBookingAvailability).toHaveBeenCalledWith({
      blockedDays: [],
      timePeriods: [],
      dateBlocks: [
        { date: '1970-01-07', timePeriod: null, recurrence: 'weekly' },
        { date: '2030-01-10', timePeriod: null },
        ...selected.map((date) => ({
          date,
          recurrence: 'monthly',
          timePeriod: {
            start: { hour: '09', minute: '30' },
            end: { hour: '10', minute: '30' },
          },
        })),
      ],
    });
    component.removeDateBlock(0);
    expect(component.dateBlocks()).toHaveLength(3);
    fixture.destroy();
  });
});
