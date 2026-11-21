import { TestBed } from '@angular/core/testing';
import { FormControl } from '@angular/forms';
import { ContactScheduleStepComponent } from './contact-schedule-step.component';

describe('ContactScheduleStepComponent date blocks', () => {
  it('disables full days and overlapping times, and clears a conflicting selection', () => {
    const fixture = TestBed.createComponent(ContactScheduleStepComponent);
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
    const fixture = TestBed.createComponent(ContactScheduleStepComponent);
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
