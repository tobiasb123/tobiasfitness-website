import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { RescheduleCalendarComponent } from './reschedule-calendar.component';

describe('RescheduleCalendarComponent', () => {
  it('marks unavailable days, navigates months and returns focus after selection or Escape', () => {
    const available = signal(new Set(['2026-03-31', '2026-04-01']));
    const fixture = TestBed.createComponent(RescheduleCalendarComponent);
    fixture.componentRef.setInput('idPrefix', 'test-date');
    fixture.componentRef.setInput('minimumDate', '2026-03-30');
    fixture.componentRef.setInput('isDateAvailable', (date: string) => available().has(date));
    const selected = vi.fn((date: string) => fixture.componentRef.setInput('selectedDate', date));
    fixture.componentInstance.dateSelected.subscribe(selected);
    document.body.appendChild(fixture.nativeElement);
    try {
      fixture.detectChanges();
      const element: HTMLElement = fixture.nativeElement;
      const trigger = element.querySelector<HTMLButtonElement>('#test-date')!;
      trigger.click();
      fixture.detectChanges();
      expect(trigger.getAttribute('aria-expanded')).toBe('true');
      expect(trigger.getAttribute('aria-controls')).toBe('test-date-calendar');
      expect(element.querySelector<HTMLButtonElement>('[aria-label="Forrige måned"]')!.disabled).toBe(true);
      const unavailable = element.querySelector<HTMLButtonElement>('[data-date="2026-03-30"]')!;
      const day = element.querySelector<HTMLButtonElement>('[data-date="2026-03-31"]')!;
      expect(unavailable.disabled).toBe(true);
      expect(unavailable.getAttribute('aria-label')).toContain('ingen ledige tider');
      expect(day.disabled).toBe(false);
      expect(day.getAttribute('aria-label')).toContain('ledige tider');
      day.click();
      fixture.detectChanges();
      expect(selected).toHaveBeenCalledWith('2026-03-31');
      expect(trigger.getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(trigger);

      trigger.click();
      fixture.detectChanges();
      element.querySelector<HTMLButtonElement>('[aria-label="Næste måned"]')!.click();
      fixture.detectChanges();
      expect(element.querySelector('.month-label')!.textContent).toContain('april 2026');
      available.set(new Set(['2026-03-31']));
      fixture.detectChanges();
      expect(element.querySelector<HTMLButtonElement>('[data-date="2026-04-01"]')!.disabled).toBe(true);
      const next = element.querySelector<HTMLButtonElement>('[aria-label="Næste måned"]')!;
      next.focus();
      next.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      fixture.detectChanges();
      expect(trigger.getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(trigger);

      fixture.componentRef.setInput('minimumDate', '2026-04-02');
      fixture.detectChanges();
      trigger.click();
      fixture.detectChanges();
      expect(element.querySelector('.month-label')!.textContent).toContain('april 2026');
      expect(element.querySelector<HTMLButtonElement>('[aria-label="Forrige måned"]')!.disabled).toBe(true);
    } finally {
      fixture.destroy();
      fixture.nativeElement.remove();
    }
  });
});
