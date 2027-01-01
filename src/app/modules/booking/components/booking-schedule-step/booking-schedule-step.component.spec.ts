import { TestBed } from '@angular/core/testing';
import { FormControl } from '@angular/forms';
import { vi } from 'vitest';
import { BookingScheduleStepComponent } from './booking-schedule-step.component';

describe('BookingScheduleStepComponent date blocks', () => {
  it('allows morning times on the second calendar day when it is 14:00 today', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-01T13:00:00Z'));
    try {
      const fixture = TestBed.createComponent(BookingScheduleStepComponent);
      const date = new FormControl<string | null>(null);
      const time = new FormControl<string | null>(null);
      fixture.componentRef.setInput('dateControl', date);
      fixture.componentRef.setInput('timeControl', time);
      fixture.componentRef.setInput('active', true);
      fixture.componentRef.setInput('blockedWeekdays', []);
      fixture.componentRef.setInput('hourOptions', ['09:00 - 10:00', '11:00 - 12:00']);
      fixture.detectChanges();
      const component = fixture.componentInstance;
      const tomorrow = component.calendarDays().find((day) => day.value === '2027-01-02');
      const earliest = component.calendarDays().find((day) => day.value === '2027-01-03');
      expect(tomorrow?.disabled).toBe(true);
      expect(earliest?.disabled).toBe(false);
      if (!earliest) throw new Error('Expected earliest booking date');
      component.selectDate(earliest);
      fixture.detectChanges();
      expect([...fixture.nativeElement.querySelectorAll('.time-option')].map((item) => item.textContent.trim()))
        .toEqual(['09:00 - 10:00', '11:00 - 12:00']);
      (fixture.nativeElement.querySelector('.time-option') as HTMLButtonElement).click();
      expect(date.value).toBe('2027-01-03');
      expect(time.value).toBe('09:00 - 10:00');
      fixture.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens at the program start month and allows selecting the start date and an available time', () => {
    const fixture = TestBed.createComponent(BookingScheduleStepComponent);
    const component = fixture.componentInstance;
    const currentMonth = component.calendarMonth();
    const month = new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 2, 1);
    const prefix = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`;
    const date = new FormControl<string | null>(null);
    const time = new FormControl<string | null>(null);
    fixture.componentRef.setInput('dateControl', date);
    fixture.componentRef.setInput('timeControl', time);
    fixture.componentRef.setInput('active', true);
    fixture.componentRef.setInput('blockedWeekdays', []);
    fixture.componentRef.setInput('hourOptions', ['09:00 - 10:00']);
    fixture.componentRef.setInput('programStart', `${prefix}-10`);
    fixture.componentRef.setInput('programEnd', `${prefix}-20`);
    fixture.detectChanges();

    (fixture.nativeElement.querySelector('#date') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(component.calendarMonth().getFullYear()).toBe(month.getFullYear());
    expect(component.calendarMonth().getMonth()).toBe(month.getMonth());
    const days = fixture.nativeElement.querySelectorAll('.calendar-day') as NodeListOf<HTMLButtonElement>;
    const startIndex = component.calendarDays().findIndex((day) => day.value === `${prefix}-10`);
    expect(days[startIndex].disabled).toBe(false);
    days[startIndex].click();
    fixture.detectChanges();
    expect(date.value).toBe(`${prefix}-10`);
    (fixture.nativeElement.querySelector('.time-option') as HTMLButtonElement).click();
    expect(time.value).toBe('09:00 - 10:00');
    fixture.destroy();
  });

  it('only enables dates within the selected program period', () => {
    const fixture = TestBed.createComponent(BookingScheduleStepComponent);
    const component = fixture.componentInstance;
    const currentMonth = component.calendarMonth();
    const month = new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1);
    component.calendarMonth.set(month);
    const prefix = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`;
    fixture.componentRef.setInput('dateControl', new FormControl<string | null>(null));
    fixture.componentRef.setInput('timeControl', new FormControl<string | null>(null));
    fixture.componentRef.setInput('blockedWeekdays', []);
    fixture.componentRef.setInput('programStart', `${prefix}-10`);
    fixture.componentRef.setInput('programEnd', `${prefix}-20`);
    fixture.detectChanges();
    expect(component.calendarDays().find((day) => day.value === `${prefix}-09`)?.disabled).toBe(true);
    expect(component.calendarDays().find((day) => day.value === `${prefix}-10`)?.disabled).toBe(false);
    expect(component.calendarDays().find((day) => day.value === `${prefix}-20`)?.disabled).toBe(false);
    expect(component.calendarDays().find((day) => day.value === `${prefix}-21`)?.disabled).toBe(true);
    fixture.destroy();
  });

  it('returns keyboard focus to the date button when the calendar is closed with Escape', () => {
    const fixture = TestBed.createComponent(BookingScheduleStepComponent);
    fixture.componentRef.setInput('dateControl', new FormControl<string | null>(null));
    fixture.componentRef.setInput('timeControl', new FormControl<string | null>(null));
    fixture.componentRef.setInput('active', true);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    const dateButton = fixture.nativeElement.querySelector('#date') as HTMLButtonElement;
    dateButton.click();
    fixture.detectChanges();
    const nextMonth = fixture.nativeElement.querySelector('[aria-label="Næste måned"]') as HTMLButtonElement;
    nextMonth.focus();
    nextMonth.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#booking-calendar')).toBeNull();
    expect(document.activeElement).toBe(dateButton);
    fixture.destroy();
    fixture.nativeElement.remove();
  });

  it('disables full days and overlapping times, and clears a conflicting selection', () => {
    const fixture = TestBed.createComponent(BookingScheduleStepComponent);
    const date = new FormControl<string | null>(null);
    const time = new FormControl<string | null>('09:00 - 10:00');
    const component = fixture.componentInstance;
    const currentMonth = component.calendarMonth();
    const month = new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1);
    component.calendarMonth.set(month);
    const year = month.getFullYear();
    const monthNumber = String(month.getMonth() + 1).padStart(2, '0');
    const wholeDay = `${year}-${monthNumber}-20`;
    const partialDay = `${year}-${monthNumber}-21`;
    fixture.componentRef.setInput('dateControl', date);
    fixture.componentRef.setInput('timeControl', time);
    fixture.componentRef.setInput('blockedWeekdays', []);
    fixture.componentRef.setInput('hourOptions', [
      '09:00 - 10:00',
      '10:00 - 11:00',
      '11:00 - 12:00',
    ]);
    fixture.componentRef.setInput('dateBlocks', [
      { date: wholeDay, timePeriod: null },
      {
        date: partialDay,
        timePeriod: { start: { hour: '09', minute: '30' }, end: { hour: '11', minute: '00' } },
      },
    ]);
    fixture.detectChanges();

    expect(component.calendarDays().find((day) => day.value === wholeDay)?.disabled).toBe(true);
    const partial = component.calendarDays().find((day) => day.value === partialDay);
    expect(partial?.disabled).toBe(false);
    if (!partial) throw new Error('Expected calendar day');
    component.selectDate(partial);
    expect(time.value).toBeNull();
    expect(component.timeOptionItems().map((option) => option.isBooked)).toEqual([
      true,
      true,
      false,
    ]);
    fixture.componentRef.setInput('dateBlocks', []);
    fixture.componentRef.setInput('bookedSlots', [
      {
        date: partialDay,
        timePeriod: { start: { hour: '09', minute: '30' }, end: { hour: '10', minute: '30' } },
      },
    ]);
    fixture.detectChanges();
    expect(component.timeOptionItems().map((option) => option.isBooked)).toEqual([
      true,
      true,
      false,
    ]);
    fixture.componentRef.setInput('dateBlocks', [
      { date: '1970-01-04', timePeriod: null, recurrence: 'weekly' },
    ]);
    fixture.detectChanges();
    const sunday = component
      .calendarDays()
      .find((day) => new Date(`${day.value}T00:00:00Z`).getUTCDay() === 0);
    expect(sunday?.disabled).toBe(true);
    fixture.destroy();
  });

  it('shows selectable available time cards only after a date is chosen', () => {
    const fixture = TestBed.createComponent(BookingScheduleStepComponent);
    const component = fixture.componentInstance;
    const date = new FormControl<string | null>(null);
    const time = new FormControl<string | null>(null);
    const currentMonth = component.calendarMonth();
    const month = new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1);
    component.calendarMonth.set(month);
    const prefix = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`;
    fixture.componentRef.setInput('dateControl', date);
    fixture.componentRef.setInput('timeControl', time);
    fixture.componentRef.setInput('active', true);
    fixture.componentRef.setInput('blockedWeekdays', []);
    fixture.componentRef.setInput('hourOptions', ['09:00 - 10:00', '10:00 - 11:00']);
    fixture.componentRef.setInput('bookedSlots', [
      {
        date: `${prefix}-10`,
        timePeriod: { start: { hour: '09', minute: '30' }, end: { hour: '10', minute: '00' } },
      },
    ]);
    fixture.componentRef.setInput('dateBlocks', [
      {
        date: `${prefix}-11`,
        timePeriod: { start: { hour: '09', minute: '00' }, end: { hour: '11', minute: '00' } },
      },
    ]);
    fixture.detectChanges();

    const element: HTMLElement = fixture.nativeElement;
    expect(element.querySelectorAll('.time-option').length).toBe(0);
    expect(element.textContent).toContain('Vælg først en dato');

    const firstDay = component.calendarDays().find((day) => day.value === `${prefix}-10`);
    if (!firstDay) throw new Error('Expected first calendar day');
    component.selectDate(firstDay);
    fixture.detectChanges();
    const cards = element.querySelectorAll<HTMLButtonElement>('.time-option');
    expect(cards.length).toBe(1);
    expect(cards[0].textContent).toContain('10:00 - 11:00');
    cards[0].click();
    fixture.detectChanges();
    expect(time.value).toBe('10:00 - 11:00');
    expect(cards[0].getAttribute('aria-pressed')).toBe('true');

    fixture.componentRef.setInput('bookedSlots', [
      {
        date: `${prefix}-10`,
        timePeriod: { start: { hour: '09', minute: '00' }, end: { hour: '11', minute: '00' } },
      },
    ]);
    fixture.detectChanges();
    expect(time.value).toBeNull();
    expect(element.textContent).toContain('Der er ingen ledige tider');

    fixture.componentRef.setInput('bookedSlots', []);
    fixture.detectChanges();
    component.selectTime('10:00 - 11:00');
    const secondDay = component.calendarDays().find((day) => day.value === `${prefix}-11`);
    if (!secondDay) throw new Error('Expected second calendar day');
    component.selectDate(secondDay);
    fixture.detectChanges();
    expect(time.value).toBeNull();
    expect(element.querySelectorAll('.time-option').length).toBe(0);
    expect(element.textContent).toContain('Der er ingen ledige tider');

    date.setValue(null);
    fixture.detectChanges();
    expect(element.textContent).toContain('Vælg først en dato');
    fixture.destroy();
  });
});
