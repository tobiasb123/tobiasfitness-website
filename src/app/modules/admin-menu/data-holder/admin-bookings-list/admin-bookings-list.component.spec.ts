import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CdkConnectedOverlay } from '@angular/cdk/overlay';
import { By } from '@angular/platform-browser';
import { Booking, BookingAvailability } from '@models/booking/interfaces';
import { calculateProgramPrice } from '@models/booking/program-price';
import { BookingFacade } from '@modules/booking';
import { vi } from 'vitest';
import { BookingFunctionsService } from '../../../booking/services/booking-functions/booking-functions.service';
import { ToastService } from '../../../core/services/toast/toast.service';
import { FIREBASE_FUNCTIONS_BASE_URL } from '../../../firebase/tokens/firebase-functions-base-url.token';
import { AdminFunctionsService } from '../../services/admin-functions.service';
import { AdminBookingsListComponent } from './admin-bookings-list.component';

@Component({
  imports: [AdminBookingsListComponent],
  template: '@if (show()) { <app-admin-bookings-list /> }',
})
class CalendarHostComponent {
  readonly show = signal(true);
}

describe('admin booking calendar', () => {
  const booking: Booking = {
    id: 'one',
    uid: 'user',
    firstName: 'Anna',
    lastName: 'Test',
    email: 'a@example.com',
    phoneNumber: '',
    service: 'Træning',
    date: '2030-01-07',
    timePeriod: { start: { hour: '09', minute: '15' }, end: { hour: '10', minute: '15' } },
  };
  const admin = {
    rescheduleCalendarBooking: vi.fn(),
    cancelCalendarBooking: vi.fn(),
    createCalendarBooking: vi.fn(),
  };
  const facade = { updateBooking: vi.fn(), deleteBooking: vi.fn(), newBooking: vi.fn() };
  const toast = { open: vi.fn() };
  const bookingFunctions = {
    getBookingAvailability: vi.fn<() => Promise<BookingAvailability>>().mockResolvedValue({
      timePeriods: [{ start: { hour: '09', minute: '00' }, end: { hour: '10', minute: '00' } }],
      blockedDays: [],
      dateBlocks: [],
    }),
    getServices: vi.fn().mockResolvedValue([{ id: 'training', title: 'Træning' }]),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      imports: [AdminBookingsListComponent],
      providers: [
        { provide: AdminFunctionsService, useValue: admin },
        { provide: BookingFacade, useValue: facade },
        { provide: ToastService, useValue: toast },
        { provide: BookingFunctionsService, useValue: bookingFunctions },
        { provide: FIREBASE_FUNCTIONS_BASE_URL, useValue: 'https://example.test/functions' },
      ],
    });
  });

  it('displays the public subscription URL and privacy warning', () => {
    const fixture = TestBed.createComponent(AdminBookingsListComponent);
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector('#calendar-feed-url') as HTMLInputElement;
    expect(input.value).toBe('https://example.test/functions/booking-getCalendarFeed/calendar.ics');
    expect(input.readOnly).toBe(true);
    expect(fixture.nativeElement.querySelector('.calendar-subscription').textContent).toContain(
      'Alle med linket kan se tiderne',
    );
    fixture.destroy();
  });

  it('displays 06:00 to 24:00 and keeps earlier bookings accessible', () => {
    const fixture = TestBed.createComponent(AdminBookingsListComponent);
    fixture.componentRef.setInput('bookings', [{
      ...booking,
      timePeriod: { start: { hour: '05', minute: '00' }, end: { hour: '05', minute: '30' } },
    }]);
    fixture.componentInstance.weekStart.set(new Date(2030, 0, 7));
    fixture.detectChanges();
    const hours = fixture.nativeElement.querySelectorAll('.time-axis div') as NodeListOf<HTMLElement>;
    expect(hours.length).toBe(18);
    expect(hours[0].textContent).toBe('06:00');
    expect(hours[17].textContent).toBe('23:00');
    const timeEnds = fixture.nativeElement.querySelectorAll('.time-end') as NodeListOf<HTMLElement>;
    expect(timeEnds.length).toBe(1);
    expect(timeEnds[0].textContent).toBe('24:00');
    expect(timeEnds[0].parentElement?.classList.contains('week-grid')).toBe(true);
    const slots = fixture.nativeElement.querySelectorAll('.day-column .available-slot');
    expect(slots.length).toBe(7 * 36);
    const card = fixture.nativeElement.querySelector('.booking-card') as HTMLButtonElement;
    expect(card.style.top).toBe('0%');
    expect(card.getAttribute('aria-label')).toContain('05:00 til 05:30');
    expect(card.querySelector('.booking-card-details')?.textContent).not.toContain('Træning');
    expect(card.lastElementChild?.textContent).toBe('Træning');
    expect(card.title).toContain('Træning');
    expect(fixture.nativeElement.textContent).toContain('Bookinger før kl. 06:00 vises øverst');
    card.click();
    fixture.detectChanges();
    expect(document.querySelector('#booking-info')?.textContent).toContain('05:00');
    fixture.destroy();
  });

  it('shows the customer’s program preferences as an estimate in booking details', () => {
    const fixture = TestBed.createComponent(AdminBookingsListComponent);
    fixture.componentRef.setInput('bookings', [{
      ...booking,
      priceEstimate: calculateProgramPrice(3, 2, 0),
    }]);
    fixture.componentInstance.weekStart.set(new Date(2030, 0, 7));
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('.booking-card') as HTMLButtonElement).click();
    fixture.detectChanges();
    const details = document.querySelector('#booking-info')?.textContent;
    expect(details).toContain('3 måned(er), 2 træning(er) om ugen');
    expect(details).toContain('10.800,00');
    expect(details).toContain('ikke en indgået aftale');
    fixture.destroy();
  });

  it('keeps the normal calendar height when its position changes while scrolling', () => {
    const fixture = TestBed.createComponent(AdminBookingsListComponent);
    fixture.detectChanges();
    const grid = fixture.nativeElement.querySelector('.calendar-scroll') as HTMLElement;
    const bounds = vi.spyOn(grid, 'getBoundingClientRect').mockReturnValue({
      top: window.innerHeight - 350,
    } as DOMRect);
    window.dispatchEvent(new Event('resize'));
    fixture.detectChanges();
    const height = getComputedStyle(grid).height;
    bounds.mockReturnValue({ top: window.innerHeight - 450 } as DOMRect);
    window.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();
    expect(getComputedStyle(grid).height).toBe(height);
    expect(grid.style.height).toBe('');
    fixture.destroy();
  });

  it('keeps the full session type available on a short booking', () => {
    const fixture = TestBed.createComponent(AdminBookingsListComponent);
    fixture.componentRef.setInput('bookings', [{
      ...booking,
      service: 'Personlig Træning med lang beskrivelse',
      timePeriod: { start: { hour: '09', minute: '00' }, end: { hour: '09', minute: '10' } },
    }]);
    fixture.componentInstance.weekStart.set(new Date(2030, 0, 7));
    fixture.detectChanges();
    const card = fixture.nativeElement.querySelector('.booking-card') as HTMLButtonElement;
    expect(card.querySelector('.booking-card-service')?.textContent).toBe(
      'Personlig Træning med lang beskrivelse',
    );
    expect(card.getAttribute('aria-label')).toContain('Personlig Træning med lang beskrivelse');
    expect(card.title).toContain('Personlig Træning med lang beskrivelse');
    card.click();
    fixture.detectChanges();
    expect(document.querySelector('#booking-info')?.textContent).toContain(
      'Personlig Træning med lang beskrivelse',
    );
    fixture.destroy();
  });

  it('starts on today on phones and navigates by day in normal and fullscreen views', () => {
    const originalWidth = window.innerWidth;
    const originalHeight = window.innerHeight;
    const matchMediaDescriptor = Object.getOwnPropertyDescriptor(window, 'matchMedia');
    window.innerWidth = 390;
    const fixture = TestBed.createComponent(AdminBookingsListComponent);
    try {
      const today = new Date();
      const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
      const dateValue = (date: Date) =>
        `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      fixture.componentRef.setInput('bookings', [{ ...booking, date: dateValue(tomorrow) }]);
      fixture.detectChanges();

      const component = fixture.componentInstance;
      const calendar = fixture.nativeElement.querySelector('.booking-calendar') as HTMLElement;
      expect(component.days().map((day) => day.value)).toEqual([dateValue(today)]);
      expect(calendar.querySelectorAll('.day-column').length).toBe(1);
      expect(calendar.querySelectorAll('.available-slot').length).toBe(36);
      expect(calendar.querySelector('.day-view')).not.toBeNull();
      expect(calendar.querySelector('.date-picker')).toBeNull();
      expect(calendar.querySelector('[aria-label="Dagskalender for bookinger"]')).not.toBeNull();
      expect(calendar.querySelector('[aria-label="Forrige dag"]')).toBeNull();
      expect(calendar.querySelector('[aria-label="Næste dag"]')).toBeNull();
      const grid = calendar.querySelector('.calendar-scroll') as HTMLElement;
      const swipe = (startX: number, endX: number) => {
        const start = new Event('touchstart', { bubbles: true });
        Object.defineProperty(start, 'touches', { value: [{ identifier: 1, clientX: startX, clientY: 100 }] });
        grid.dispatchEvent(start);
        const end = new Event('touchend', { bubbles: true });
        Object.defineProperties(end, {
          touches: { value: [] },
          changedTouches: { value: [{ identifier: 1, clientX: endX, clientY: 100 }] },
        });
        grid.dispatchEvent(end);
      };

      swipe(200, 100);
      fixture.detectChanges();
      expect(component.days().map((day) => day.value)).toEqual([dateValue(tomorrow)]);
      expect(calendar.querySelector('.day-column')?.classList.contains('swipe-next')).toBe(true);
      expect(calendar.querySelector('.calendar-header.swipe-next')).not.toBeNull();
      expect(calendar.querySelector('.booking-card')?.textContent).toContain('Anna');
      const card = calendar.querySelector('.booking-card') as HTMLButtonElement;
      const cardDetails = card.querySelector('.booking-card-details') as HTMLElement;
      expect(Array.from(cardDetails.children).map((child) => child.textContent?.trim())).toEqual([
        'Anna Test', '09:15–10:15',
      ]);
      expect(card.querySelector('.booking-card-service')?.textContent).toBe('Træning');
      expect(getComputedStyle(card).display).toBe('grid');

      component.toggleFullscreen();
      fixture.detectChanges();
      expect(component.days().map((day) => day.value)).toEqual([dateValue(tomorrow)]);
      swipe(100, 200);
      fixture.detectChanges();
      expect(component.days()[0].value).toBe(dateValue(today));
      expect(calendar.querySelector('.day-column')?.classList.contains('swipe-previous')).toBe(true);
      (calendar.querySelector('.day-column') as HTMLElement).dispatchEvent(new Event('animationend'));
      fixture.detectChanges();
      expect(component.swipeDirection()).toBeNull();
      component.selectedDay.set(new Date(2030, 11, 31));
      fixture.detectChanges();
      swipe(200, 100);
      fixture.detectChanges();
      expect(component.days()[0].value).toBe('2031-01-01');
      const dateInput = calendar.querySelector('input[type="date"]') as HTMLInputElement;
      dateInput.value = '2030-12-25';
      dateInput.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(component.days()[0].value).toBe('2030-12-25');
      expect(component.swipeDirection()).toBeNull();
      (Array.from(calendar.querySelectorAll('button')).find(
        (button) => button.textContent?.trim() === 'I dag',
      ) as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(component.days()[0].value).toBe(dateValue(today));

      window.innerWidth = 800;
      window.dispatchEvent(new Event('resize'));
      fixture.detectChanges();
      expect(component.days().length).toBe(7);
      expect(calendar.querySelector('.date-picker')).not.toBeNull();
      window.innerHeight = 390;
      window.matchMedia = vi.fn().mockImplementation((query: string) => ({
        matches: query === '(pointer: coarse)',
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }));
      window.dispatchEvent(new Event('resize'));
      fixture.detectChanges();
      expect(component.days().map((day) => day.value)).toEqual([dateValue(today)]);
      window.innerHeight = originalHeight;
      window.innerWidth = 390;
      window.dispatchEvent(new Event('resize'));
      fixture.detectChanges();
      expect(component.days().map((day) => day.value)).toEqual([dateValue(today)]);
    } finally {
      fixture.destroy();
      window.innerWidth = originalWidth;
      window.innerHeight = originalHeight;
      if (matchMediaDescriptor) Object.defineProperty(window, 'matchMedia', matchMediaDescriptor);
      else Reflect.deleteProperty(window, 'matchMedia');
    }
  });

  it('navigates desktop weeks using the month calendar in normal and fullscreen views', () => {
    const fixture = TestBed.createComponent(AdminBookingsListComponent);
    try {
      const component = fixture.componentInstance;
      component.pickerMonth.set(new Date(2028, 11, 1));
      component.selectedDay.set(new Date(2028, 11, 31));
      component.weekStart.set(new Date(2028, 11, 25));
      fixture.detectChanges();
      const calendar = fixture.nativeElement.querySelector('.booking-calendar') as HTMLElement;
      const picker = calendar.querySelector('.date-picker') as HTMLElement;
      const dayButton = (day: number) => Array.from(picker.querySelectorAll('.date-picker-day'))
        .find((button) => button.textContent?.trim() === String(day)) as HTMLButtonElement;
      expect(picker.querySelector('h4')?.textContent?.trim()).toBe('december 2028');
      expect(dayButton(31).getAttribute('aria-pressed')).toBe('true');
      expect(picker.querySelectorAll('.in-week').length).toBe(7);
      expect(calendar.querySelector('[aria-label="Forrige uge"]')).toBeNull();
      expect(calendar.querySelector('[aria-label="Næste uge"]')).toBeNull();

      (picker.querySelector('[aria-label="Næste måned"]') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(picker.querySelector('h4')?.textContent?.trim()).toBe('januar 2029');
      expect(component.days()[0].value).toBe('2028-12-25');
      dayButton(1).focus();
      dayButton(1).click();
      fixture.detectChanges();
      expect(component.days().map((day) => day.value)).toEqual([
        '2029-01-01', '2029-01-02', '2029-01-03', '2029-01-04',
        '2029-01-05', '2029-01-06', '2029-01-07',
      ]);
      expect(dayButton(1).getAttribute('aria-pressed')).toBe('true');
      expect(document.activeElement).toBe(dayButton(1));
      expect(picker.querySelectorAll('.in-week').length).toBe(7);

      component.toggleFullscreen();
      fixture.detectChanges();
      expect(document.querySelector('.booking-calendar.fullscreen .date-picker')).toBe(picker);
      (picker.querySelector('[aria-label="Forrige måned"]') as HTMLButtonElement).click();
      (picker.querySelector('[aria-label="Forrige måned"]') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(picker.querySelector('h4')?.textContent?.trim()).toBe('november 2028');
      dayButton(30).click();
      fixture.detectChanges();
      expect(component.days()[0].value).toBe('2028-11-27');
      (picker.querySelector('.date-picker-today') as HTMLButtonElement).click();
      fixture.detectChanges();
      const today = new Date();
      const selected = component.selectedDay();
      expect(selected.toDateString()).toBe(today.toDateString());
      expect(component.days().some((day) => day.value ===
        `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`)).toBe(true);

      component.pickerMonth.set(new Date(2028, 1, 1));
      fixture.detectChanges();
      expect(picker.querySelectorAll('.date-picker-day').length).toBe(29);
      dayButton(29).click();
      fixture.detectChanges();
      expect(component.days()[0].value).toBe('2028-02-28');

      fixture.componentRef.setInput('bookings', [booking]);
      component.pickerMonth.set(new Date(2030, 0, 1));
      fixture.detectChanges();
      dayButton(8).click();
      fixture.detectChanges();
      expect(calendar.querySelector('.booking-card')?.textContent).toContain('Anna');
      (calendar.querySelector('.booking-card') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(document.querySelector('#booking-info')).not.toBeNull();
      dayButton(15).click();
      fixture.detectChanges();
      expect(component.days()[0].value).toBe('2030-01-14');
      expect(document.querySelector('#booking-info')).toBeNull();
    } finally {
      fixture.destroy();
    }
  });

  it('moves the phone day with the finger and restores it when a swipe is cancelled or too short', () => {
    const originalWidth = window.innerWidth;
    window.innerWidth = 390;
    const fixture = TestBed.createComponent(AdminBookingsListComponent);
    try {
      fixture.detectChanges();
      const component = fixture.componentInstance;
      component.selectedDay.set(new Date(2030, 0, 7));
      fixture.detectChanges();
      const calendar = fixture.nativeElement.querySelector('.calendar-scroll') as HTMLElement;
      const dispatch = (type: string, touches: object[], changedTouches: object[] = []) => {
        const event = new Event(type, { bubbles: true });
        Object.defineProperties(event, {
          touches: { value: touches },
          changedTouches: { value: changedTouches },
        });
        calendar.dispatchEvent(event);
        fixture.detectChanges();
      };
      const touch = (x: number, y: number) => ({ identifier: 1, clientX: x, clientY: y });
      const column = calendar.querySelector('.day-column') as HTMLElement;
      const header = calendar.querySelector('.calendar-header:not(.time-heading)') as HTMLElement;

      dispatch('touchstart', [touch(200, 100)]);
      dispatch('touchmove', [touch(175, 103)]);
      expect(column.style.transform).toBe('translateX(-25px)');
      expect(header.style.transform).toBe('translateX(-25px)');
      expect(column.classList.contains('swipe-dragging')).toBe(true);
      expect(component.days()[0].value).toBe('2030-01-07');
      dispatch('touchmove', [touch(165, 104)]);
      expect(column.style.transform).toBe('translateX(-35px)');
      dispatch('touchend', [], [touch(165, 104)]);
      expect(column.style.transform).toBe('translateX(0px)');
      expect(column.classList.contains('swipe-dragging')).toBe(false);
      expect(component.days()[0].value).toBe('2030-01-07');

      dispatch('touchstart', [touch(100, 100)]);
      dispatch('touchmove', [touch(170, 102)]);
      expect(column.style.transform).toBe('translateX(70px)');
      dispatch('touchcancel', []);
      expect(column.style.transform).toBe('translateX(0px)');
      expect(component.days()[0].value).toBe('2030-01-07');

      dispatch('touchstart', [touch(200, 100)]);
      dispatch('touchmove', [touch(198, 120)]);
      dispatch('touchmove', [touch(100, 125)]);
      expect(column.style.transform).toBe('translateX(0px)');
      dispatch('touchend', [], [touch(100, 125)]);
      expect(component.days()[0].value).toBe('2030-01-07');

      dispatch('touchstart', [touch(200, 100)]);
      dispatch('touchmove', [touch(130, 102)]);
      expect(column.style.transform).toBe('translateX(-70px)');
      dispatch('touchend', [], [touch(130, 102)]);
      expect(component.days()[0].value).toBe('2030-01-08');
      expect(calendar.querySelector('.day-column')?.classList.contains('swipe-next')).toBe(true);
    } finally {
      fixture.destroy();
      window.innerWidth = originalWidth;
    }
  });

  it('ignores short, vertical, cancelled and multi-touch gestures and desktop swipes', () => {
    const originalWidth = window.innerWidth;
    window.innerWidth = 390;
    const fixture = TestBed.createComponent(AdminBookingsListComponent);
    try {
      fixture.detectChanges();
      const component = fixture.componentInstance;
      component.selectedDay.set(new Date(2030, 0, 7));
      fixture.detectChanges();
      const grid = fixture.nativeElement.querySelector('.calendar-scroll') as HTMLElement;
      const touch = (identifier: number, x: number, y: number) => ({ identifier, clientX: x, clientY: y });
      const dispatch = (type: string, touches: object[], changedTouches: object[] = []) => {
        const event = new Event(type, { bubbles: true });
        Object.defineProperties(event, {
          touches: { value: touches },
          changedTouches: { value: changedTouches },
        });
        grid.dispatchEvent(event);
      };
      const start = touch(1, 200, 100);
      for (const end of [touch(1, 160, 100), touch(1, 140, 180), touch(2, 100, 100)]) {
        dispatch('touchstart', [start]);
        dispatch('touchend', [], [end]);
      }
      dispatch('touchstart', [start]);
      dispatch('touchcancel', []);
      dispatch('touchend', [], [touch(1, 100, 100)]);
      dispatch('touchstart', [start]);
      dispatch('touchstart', [start, touch(2, 210, 100)]);
      dispatch('touchend', [], [touch(1, 100, 100)]);
      expect(component.days()[0].value).toBe('2030-01-07');
      expect(component.swipeDirection()).toBeNull();

      window.innerWidth = 800;
      window.dispatchEvent(new Event('resize'));
      fixture.detectChanges();
      const week = component.days().map((day) => day.value);
      dispatch('touchstart', [start]);
      dispatch('touchend', [], [touch(1, 100, 100)]);
      expect(component.days().map((day) => day.value)).toEqual(week);
      expect(fixture.nativeElement.querySelector('.date-picker')).not.toBeNull();
      expect(fixture.nativeElement.querySelector('[aria-label="Forrige uge"]')).toBeNull();
      expect(fixture.nativeElement.querySelector('[aria-label="Næste uge"]')).toBeNull();
    } finally {
      fixture.destroy();
      window.innerWidth = originalWidth;
    }
  });

  it('maps drops to the same time at different calendar heights, including the edges', () => {
    const fixture = TestBed.createComponent(AdminBookingsListComponent);
    fixture.componentRef.setInput('bookings', [booking]);
    const component = fixture.componentInstance;
    fixture.detectChanges();
    const dialog = fixture.nativeElement.querySelector('.move-dialog') as HTMLDialogElement;
    dialog.showModal = vi.fn();
    dialog.close = vi.fn();
    for (const [height, position, expected] of [
      [360, 0, '06:00'],
      [360, 110, '11:30'],
      [720, 220, '11:30'],
      [720, 720, '23:30'],
    ] as const) {
      component.startDrag(booking, { dataTransfer: null } as unknown as DragEvent);
      component.dropOnDay('2030-01-08', {
        preventDefault: vi.fn(),
        currentTarget: { getBoundingClientRect: () => ({ top: 100, height }) },
        clientY: 100 + position,
      } as unknown as DragEvent);
      expect(component.pendingMove()?.time).toBe(expected);
      component.dismissMove();
    }
    fixture.destroy();
  });

  it('refreshes availability when returning from booking settings', async () => {
    const fixture = TestBed.createComponent(AdminBookingsListComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.componentInstance.availability()?.timePeriods[0].end.minute).toBe('00');
    fixture.componentRef.setInput('active', false);
    fixture.detectChanges();
    bookingFunctions.getBookingAvailability.mockResolvedValueOnce({
      timePeriods: [{ start: { hour: '09', minute: '00' }, end: { hour: '09', minute: '30' } }],
      blockedDays: [],
      dateBlocks: [],
    });
    fixture.componentRef.setInput('active', true);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.componentInstance.availability()?.timePeriods[0].end.minute).toBe('30');
    fixture.destroy();
  });

  it('shows recurring and partial customer blocks without disabling admin booking', async () => {
    bookingFunctions.getBookingAvailability.mockResolvedValueOnce({
      timePeriods: [{ start: { hour: '09', minute: '00' }, end: { hour: '10', minute: '00' } }],
      blockedDays: [1],
      dateBlocks: [
        { date: '2030-01-01', recurrence: 'weekly', timePeriod: {
          start: { hour: '08', minute: '15' }, end: { hour: '09', minute: '45' },
        } },
        { date: '2030-01-09', timePeriod: null },
        { date: '2030-01-10', timePeriod: {
          start: { hour: '05', minute: '00' }, end: { hour: '07', minute: '00' },
        } },
        { date: '2030-01-15', recurrence: 'weekly', timePeriod: null },
      ],
    });
    const fixture = TestBed.createComponent(AdminBookingsListComponent);
    fixture.componentInstance.weekStart.set(new Date(2030, 0, 7));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const days = fixture.nativeElement.querySelectorAll('.day-column') as NodeListOf<HTMLElement>;
    const monday = days[0].querySelector('.blocked-period') as HTMLElement;
    expect(monday.style.top).toBe('0%');
    expect(monday.style.height).toBe('100%');
    expect((days[0].querySelectorAll('.available-slot')[6] as HTMLButtonElement).disabled).toBe(false);
    const tuesday = days[1].querySelector('.blocked-period') as HTMLElement;
    expect(parseFloat(tuesday.style.top)).toBeCloseTo(12.5);
    expect(parseFloat(tuesday.style.height)).toBeCloseTo(100 / 12);
    expect((days[2].querySelector('.blocked-period') as HTMLElement).style.height).toBe('100%');
    const thursday = days[3].querySelector('.blocked-period') as HTMLElement;
    expect(thursday.style.top).toBe('0%');
    expect(parseFloat(thursday.style.height)).toBeCloseTo(100 / 18);
    expect(fixture.nativeElement.querySelector('[aria-label="Blokerede dage og tider i kalenderen"]').textContent)
      .toContain('Blokeret kl. 08:15–09:45');
    expect(fixture.nativeElement.querySelector('.calendar-legend').textContent).toContain('Blokeret for kunder');
    fixture.destroy();
  });

  it('creates a booking from a free slot while excluding hidden overlapping bookings', async () => {
    const fixture = TestBed.createComponent(AdminBookingsListComponent);
    fixture.componentRef.setInput('bookings', []);
    fixture.componentRef.setInput('allBookings', [booking]);
    fixture.componentRef.setInput('users', [{
      uid: 'user', firstName: 'Anna', lastName: 'Test', email: 'a@example.com',
    }]);
    fixture.componentInstance.weekStart.set(new Date(2030, 0, 7));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const day = fixture.nativeElement.querySelector('.day-column') as HTMLElement;
    const daySlots = day.querySelectorAll('.available-slot') as NodeListOf<HTMLButtonElement>;
    expect(daySlots[8].disabled).toBe(true);
    expect(daySlots[9].disabled).toBe(false);
    expect(daySlots[8].classList.contains('unavailable')).toBe(true);
    expect(daySlots[8].getAttribute('aria-label')).toContain('Kan ikke oprette booking');
    expect(daySlots[9].classList.contains('unavailable')).toBe(false);
    expect(fixture.nativeElement.querySelector('.calendar-legend').textContent).toContain(
      'Kan ikke oprettes her',
    );
    const dialog = fixture.nativeElement.querySelector('app-booking-create-dialog dialog') as HTMLDialogElement;
    dialog.showModal = vi.fn();
    dialog.close = vi.fn();
    daySlots[9].click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(dialog.showModal).toHaveBeenCalledOnce();
    const date = dialog.querySelector('#create-date') as HTMLInputElement;
    const hour = dialog.querySelector('#create-start-hour') as HTMLSelectElement;
    const minute = dialog.querySelector('#create-start-minute') as HTMLSelectElement;
    expect(date.value).toBe('2030-01-07');
    expect(hour.value).toBe('10');
    expect(minute.value).toBe('30');
    expect(Array.from(hour.options, (option) => option.value)).toEqual(
      Array.from({ length: 24 }, (_, value) => String(value).padStart(2, '0')),
    );
    expect(Array.from(minute.options, (option) => option.value)).toEqual(['00', '15', '30', '45']);
    const duration = dialog.querySelector('#create-duration') as HTMLSelectElement;
    expect(Array.from(duration.options, (option) => option.value)).toEqual(['30', '60', '90', '120']);
    minute.value = '15';
    minute.dispatchEvent(new Event('change', { bubbles: true }));
    fixture.detectChanges();
    expect(duration.options.length).toBe(4);
    minute.value = '00';
    minute.dispatchEvent(new Event('change', { bubbles: true }));
    fixture.detectChanges();
    expect(duration.options.length).toBe(0);
    hour.value = '11';
    hour.dispatchEvent(new Event('change', { bubbles: true }));
    fixture.detectChanges();
    minute.value = '45';
    minute.dispatchEvent(new Event('change', { bubbles: true }));
    fixture.detectChanges();
    const customer = dialog.querySelector('#create-customer') as HTMLSelectElement;
    customer.value = 'user';
    customer.dispatchEvent(new Event('change', { bubbles: true }));
    const service = dialog.querySelector('#create-service') as HTMLSelectElement;
    service.value = 'training';
    service.dispatchEvent(new Event('change', { bubbles: true }));
    duration.value = '120';
    duration.dispatchEvent(new Event('change', { bubbles: true }));
    const created = {
      ...booking,
      id: 'new',
      timePeriod: { start: { hour: '11', minute: '45' }, end: { hour: '13', minute: '45' } },
    };
    admin.createCalendarBooking.mockResolvedValueOnce({ booking: created, notificationSent: false });
    (dialog.querySelector('form') as HTMLFormElement).dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );
    await fixture.whenStable();
    expect(admin.createCalendarBooking).toHaveBeenCalledWith({
      uid: 'user', serviceId: 'training', date: '2030-01-07', start: '11:45', durationMinutes: 120,
    });
    expect(facade.newBooking).toHaveBeenCalledWith(created);
    expect(toast.open).toHaveBeenCalledWith(expect.stringContaining('mailen kunne ikke sendes'), 'warning');
    expect(dialog.close).toHaveBeenCalledOnce();
    fixture.destroy();
  });

  it('keeps the creation form open if the slot becomes unavailable', async () => {
    const fixture = TestBed.createComponent(AdminBookingsListComponent);
    fixture.componentRef.setInput('users', [{
      uid: 'user', firstName: 'Anna', lastName: 'Test', email: 'a@example.com',
    }]);
    fixture.componentInstance.weekStart.set(new Date(2030, 0, 7));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const dialog = fixture.nativeElement.querySelector('app-booking-create-dialog dialog') as HTMLDialogElement;
    dialog.showModal = vi.fn();
    dialog.close = vi.fn();
    const day = fixture.nativeElement.querySelector('.day-column') as HTMLElement;
    (day.querySelectorAll('.available-slot')[9] as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    for (const [selector, value] of [['#create-customer', 'user'], ['#create-service', 'training']]) {
      const select = dialog.querySelector(selector) as HTMLSelectElement;
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
    admin.createCalendarBooking.mockRejectedValueOnce(new Error('Dette tidsrum er ikke tilgængeligt'));
    (dialog.querySelector('form') as HTMLFormElement).dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );
    await fixture.whenStable();
    fixture.detectChanges();
    expect(dialog.querySelector('[role="alert"]')?.textContent).toContain('ikke tilgængeligt');
    expect(facade.newBooking).not.toHaveBeenCalled();
    expect(dialog.close).not.toHaveBeenCalled();
    (Array.from(dialog.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Annuller',
    ) as HTMLButtonElement).click();
    expect(dialog.close).toHaveBeenCalledOnce();
    fixture.destroy();
  });

  it('offers only durations that fit before another booking in fullscreen', async () => {
    bookingFunctions.getBookingAvailability.mockResolvedValueOnce({
      blockedDays: [],
      dateBlocks: [],
      timePeriods: [
        { start: { hour: '09', minute: '00' }, end: { hour: '09', minute: '30' } },
        { start: { hour: '10', minute: '00' }, end: { hour: '11', minute: '00' } },
      ],
    });
    const fixture = TestBed.createComponent(AdminBookingsListComponent);
    fixture.componentRef.setInput('allBookings', [{
      ...booking,
      timePeriod: { start: { hour: '11', minute: '15' }, end: { hour: '12', minute: '15' } },
    }]);
    fixture.componentInstance.weekStart.set(new Date(2030, 0, 7));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    fixture.componentInstance.toggleFullscreen();
    fixture.detectChanges();
    const calendar = document.querySelector('.booking-calendar.fullscreen') as HTMLElement;
    const dialog = calendar.querySelector('app-booking-create-dialog dialog') as HTMLDialogElement;
    dialog.showModal = vi.fn();
    dialog.close = vi.fn();
    const day = calendar.querySelector('.day-column') as HTMLElement;
    (day.querySelectorAll('.available-slot')[9] as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const durations = Array.from(dialog.querySelectorAll('#create-duration option')) as HTMLOptionElement[];
    expect(durations.map((option) => option.value)).toEqual(['30']);
    calendar.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(fixture.componentInstance.isFullscreen()).toBe(true);
    (Array.from(dialog.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Annuller',
    ) as HTMLButtonElement).click();
    fixture.componentInstance.toggleFullscreen();
    fixture.destroy();
  });

  it('expands the calendar while keeping booking actions available and restores it on exit', async () => {
    const fixture = TestBed.createComponent(AdminBookingsListComponent);
    fixture.componentRef.setInput('bookings', [booking]);
    fixture.componentRef.setInput('searchQuery', 'Anna');
    fixture.componentInstance.weekStart.set(new Date(2030, 0, 7));
    fixture.detectChanges();
    const searchChanged = vi.fn();
    fixture.componentInstance.searchChanged.subscribe(searchChanged);

    const calendar = fixture.nativeElement.querySelector('.booking-calendar') as HTMLElement;
    const subscription = calendar.querySelector('.calendar-subscription') as HTMLElement;
    const intro = calendar.querySelector('.calendar-intro') as HTMLElement;
    expect(subscription.hidden).toBe(false);
    expect(Array.from(calendar.querySelectorAll('.calendar-toolbar button')).some(
      (button) => button.textContent?.trim() === 'Opret booking',
    )).toBe(false);
    const toggle = Array.from(calendar.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Fuld skærm',
    ) as HTMLButtonElement;
    toggle.click();
    fixture.detectChanges();
    expect(calendar.parentElement?.parentElement).toBe(document.body);
    expect(calendar.classList.contains('fullscreen')).toBe(true);
    expect(subscription.hidden).toBe(true);
    expect(intro.classList.contains('visually-hidden')).toBe(true);
    expect(toggle.textContent?.trim()).toBe('Luk fuld skærm');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(document.activeElement).toBe(toggle);
    const search = calendar.querySelector('input[type="search"]') as HTMLInputElement;
    expect(search.value).toBe('Anna');
    search.value = 'Bo';
    search.dispatchEvent(new Event('input'));
    expect(searchChanged).toHaveBeenCalledWith('Bo');

    (calendar.querySelector('.booking-card') as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    const info = document.querySelector('#booking-info') as HTMLElement;
    expect(info.textContent).toContain('Anna Test');
    (Array.from(info.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Aflys booking',
    ) as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(info.textContent).toContain('Ja, aflys');
    expect(admin.cancelCalendarBooking).not.toHaveBeenCalled();

    (info.querySelector('[aria-label="Luk bookinginformation"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    calendar.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.nativeElement.contains(calendar)).toBe(true);
    expect(calendar.classList.contains('fullscreen')).toBe(false);
    expect(subscription.hidden).toBe(false);
    expect(intro.classList.contains('visually-hidden')).toBe(false);
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(document.activeElement).toBe(toggle);
    fixture.destroy();
  });

  it('expands and restores the phone fullscreen calendar without losing day navigation', async () => {
    const originalWidth = window.innerWidth;
    window.innerWidth = 390;
    const fixture = TestBed.createComponent(AdminBookingsListComponent);
    try {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      const component = fixture.componentInstance;
      const calendar = fixture.nativeElement.querySelector('.booking-calendar') as HTMLElement;
      const grid = calendar.querySelector('.calendar-scroll') as HTMLElement;
      expect(calendar.querySelector('[aria-controls="booking-calendar-grid"]')).toBeNull();
      const fullscreen = grid.previousElementSibling as HTMLButtonElement;
      expect(fullscreen.classList.contains('calendar-fullscreen-toggle')).toBe(true);
      expect(getComputedStyle(fullscreen).width).toBe('100%');
      expect(fullscreen.textContent?.trim()).toBe('Fuld skærm');
      component.toggleFullscreen();
      fixture.detectChanges();
      const expand = calendar.querySelector('[aria-controls="booking-calendar-grid"]') as HTMLButtonElement;
      expect(expand.getAttribute('aria-label')).toBe('Tid: Gør kalenderen større');
      expect(grid.previousElementSibling).toBe(fullscreen);
      expect(fullscreen.textContent?.trim()).toBe('Luk fuld skærm');
      expect(calendar.querySelector('.week-navigation input[type="date"]')).not.toBeNull();
      expect(calendar.querySelector('.calendar-legend')).not.toBeNull();
      expand.focus();
      expand.click();
      fixture.detectChanges();
      expect(document.activeElement).toBe(expand);
      expect(expand.getAttribute('aria-label')).toBe('Tid: Gør kalenderen mindre');
      expect(grid.previousElementSibling).toBe(fullscreen);
      expect(calendar.querySelector('.week-navigation')?.hasAttribute('inert')).toBe(true);
      expect(calendar.querySelector('.calendar-information')?.classList.contains('collapsed')).toBe(true);
      const date = component.days()[0].value;
      const start = new Event('touchstart', { bubbles: true });
      Object.defineProperty(start, 'touches', { value: [{ identifier: 1, clientX: 200, clientY: 100 }] });
      grid.dispatchEvent(start);
      const end = new Event('touchend', { bubbles: true });
      Object.defineProperties(end, {
        touches: { value: [] },
        changedTouches: { value: [{ identifier: 1, clientX: 100, clientY: 100 }] },
      });
      grid.dispatchEvent(end);
      fixture.detectChanges();
      expect(component.days()[0].value).not.toBe(date);

      expand.click();
      fixture.detectChanges();
      expect(expand.getAttribute('aria-label')).toBe('Tid: Gør kalenderen større');
      expect(calendar.querySelector('.week-navigation input[type="date"]')).not.toBeNull();
      expect(calendar.querySelector('.calendar-legend')).not.toBeNull();
      expect(calendar.querySelector('.week-navigation')?.hasAttribute('inert')).toBe(false);

      expand.click();
      fixture.detectChanges();
      component.toggleFullscreen();
      fixture.detectChanges();
      expect(component.calendarExpanded()).toBe(false);
      expect(calendar.classList.contains('fullscreen')).toBe(false);
      component.toggleFullscreen();
      fixture.detectChanges();
      expect(component.calendarExpanded()).toBe(false);

      const restoredExpand = calendar.querySelector('[aria-controls="booking-calendar-grid"]') as HTMLButtonElement;
      restoredExpand.focus();
      restoredExpand.click();
      fixture.detectChanges();
      window.innerWidth = 800;
      window.dispatchEvent(new Event('resize'));
      fixture.detectChanges();
      await fixture.whenStable();
      expect(component.calendarExpanded()).toBe(false);
      expect(calendar.querySelector('[aria-controls="booking-calendar-grid"]')).toBeNull();
      expect((document.activeElement as HTMLElement).textContent?.trim()).toBe('Luk fuld skærm');
      component.toggleFullscreen();
      fixture.detectChanges();
    } finally {
      fixture.destroy();
      window.innerWidth = originalWidth;
    }
  });

  it('resizes only for deliberate vertical swipes on the fullscreen phone calendar', () => {
    const originalWidth = window.innerWidth;
    window.innerWidth = 390;
    const fixture = TestBed.createComponent(AdminBookingsListComponent);
    try {
      fixture.detectChanges();
      const component = fixture.componentInstance;
      const calendar = fixture.nativeElement.querySelector('.booking-calendar') as HTMLElement;
      const grid = calendar.querySelector('.calendar-scroll') as HTMLElement;
      const touch = (x: number, y: number, identifier = 1) => ({ identifier, clientX: x, clientY: y });
      const dispatch = (type: string, touches: object[], changedTouches: object[] = []) => {
        const event = new Event(type, { bubbles: true });
        Object.defineProperties(event, {
          touches: { value: touches },
          changedTouches: { value: changedTouches },
        });
        grid.dispatchEvent(event);
        fixture.detectChanges();
      };
      const swipe = (start: object, end: object) => {
        dispatch('touchstart', [start]);
        dispatch('touchmove', [end]);
        dispatch('touchend', [], [end]);
      };
      swipe(touch(100, 200), touch(100, 100));
      expect(component.calendarExpanded()).toBe(false);
      expect(grid.classList.contains('resize-swipe')).toBe(false);

      component.toggleFullscreen();
      fixture.detectChanges();
      expect(grid.classList.contains('resize-swipe')).toBe(true);
      expect(grid.getAttribute('aria-describedby')).toBe('calendar-size-swipe-hint');
      const day = component.days()[0].value;
      const expand = calendar.querySelector('.calendar-size-control') as HTMLButtonElement;
      const fullscreen = calendar.querySelector('.calendar-fullscreen-toggle') as HTMLButtonElement;
      const information = calendar.querySelector('.calendar-information') as HTMLElement;
      const informationContent = calendar.querySelector('.calendar-information-content') as HTMLElement;
      vi.spyOn(informationContent, 'getBoundingClientRect').mockReturnValue({ height: 200 } as DOMRect);
      (calendar.querySelector('.week-navigation input[type="date"]') as HTMLInputElement).focus();
      dispatch('touchstart', [touch(100, 200)]);
      dispatch('touchmove', [touch(102, 150)]);
      expect(information.style.gridTemplateRows).toBe('minmax(0, 0.75fr)');
      expect(component.calendarExpanded()).toBe(false);
      dispatch('touchend', [], [touch(102, 100)]);
      expect(component.calendarExpanded()).toBe(true);
      expect(information.style.gridTemplateRows).toBe('');
      expect(document.activeElement).toBe(fullscreen);
      expect(expand.getAttribute('aria-label')).toBe('Tid: Gør kalenderen mindre');
      expect(component.days()[0].value).toBe(day);
      swipe(touch(100, 200), touch(100, 100));
      expect(component.calendarExpanded()).toBe(true);

      swipe(touch(100, 100), touch(102, 130));
      expect(component.calendarExpanded()).toBe(true);
      dispatch('touchstart', [touch(100, 100)]);
      dispatch('touchmove', [touch(100, 200)]);
      expect(information.style.gridTemplateRows).toBe('minmax(0, 0.5fr)');
      dispatch('touchcancel', []);
      expect(information.style.gridTemplateRows).toBe('');
      dispatch('touchend', [], [touch(100, 200)]);
      expect(component.calendarExpanded()).toBe(true);
      dispatch('touchstart', [touch(100, 100)]);
      dispatch('touchstart', [touch(100, 100), touch(110, 110, 2)]);
      dispatch('touchend', [], [touch(100, 200)]);
      expect(component.calendarExpanded()).toBe(true);
      dispatch('touchstart', [touch(100, 100)]);
      dispatch('touchmove', [touch(102, 150)]);
      expect(information.style.gridTemplateRows).toBe('minmax(0, 0.25fr)');
      dispatch('touchend', [], [touch(102, 200)]);
      expect(component.calendarExpanded()).toBe(false);
      expect(expand.getAttribute('aria-label')).toBe('Tid: Gør kalenderen større');

      window.innerWidth = 800;
      window.dispatchEvent(new Event('resize'));
      fixture.detectChanges();
      expect(grid.classList.contains('resize-swipe')).toBe(false);
      swipe(touch(100, 200), touch(100, 100));
      expect(component.calendarExpanded()).toBe(false);
    } finally {
      fixture.destroy();
      window.innerWidth = originalWidth;
    }
  });

  it('keeps the drag confirmation inside fullscreen', () => {
    const fixture = TestBed.createComponent(AdminBookingsListComponent);
    fixture.componentRef.setInput('bookings', [booking]);
    fixture.componentInstance.weekStart.set(new Date(2030, 0, 7));
    fixture.detectChanges();
    const component = fixture.componentInstance;
    const calendar = fixture.nativeElement.querySelector('.booking-calendar') as HTMLElement;
    const dialog = calendar.querySelector('dialog') as HTMLDialogElement;
    dialog.showModal = vi.fn();
    dialog.close = vi.fn();
    component.toggleFullscreen();
    fixture.detectChanges();
    component.startDrag(booking, {
      currentTarget: calendar.querySelector('.booking-card'),
      dataTransfer: { setData: vi.fn(), effectAllowed: '' },
    } as unknown as DragEvent);
    component.dropOnDay('2030-01-08', {
      preventDefault: vi.fn(),
      currentTarget: { getBoundingClientRect: () => ({ top: 0, height: 720 }) },
      clientY: 300,
    } as unknown as DragEvent);
    fixture.detectChanges();
    expect(dialog.showModal).toHaveBeenCalledOnce();
    expect(dialog.textContent).toContain('2030-01-08');
    calendar.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(component.isFullscreen()).toBe(true);
    component.dismissMove();
    component.toggleFullscreen();
    fixture.destroy();
  });

  it('can open a customer profile without leaving fullscreen', () => {
    const fixture = TestBed.createComponent(AdminBookingsListComponent);
    fixture.componentRef.setInput('bookings', [booking]);
    fixture.componentInstance.weekStart.set(new Date(2030, 0, 7));
    fixture.detectChanges();
    const component = fixture.componentInstance;
    const opened = vi.fn();
    component.bookingOpened.subscribe(opened);
    component.toggleFullscreen();
    fixture.detectChanges();
    const calendar = document.querySelector('.booking-calendar.fullscreen') as HTMLElement;
    (calendar.querySelector('.booking-card') as HTMLButtonElement).click();
    fixture.detectChanges();
    const info = document.querySelector('#booking-info') as HTMLElement;
    (Array.from(info.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Åbn kunde',
    ) as HTMLButtonElement).click();
    expect(opened).toHaveBeenCalledWith('user');
    expect(component.isFullscreen()).toBe(true);
    fixture.componentRef.setInput('profileEditorOpen', true);
    fixture.detectChanges();
    calendar.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(component.isFullscreen()).toBe(true);
    fixture.componentRef.setInput('profileEditorOpen', false);
    fixture.detectChanges();
    component.focusCalendar();
    expect(document.activeElement).toBe(calendar.querySelector('#calendar-title'));
    component.toggleFullscreen();
    fixture.destroy();
  });

  it('removes a fullscreen calendar when its component is destroyed', () => {
    const fixture = TestBed.createComponent(AdminBookingsListComponent);
    fixture.detectChanges();
    const calendar = fixture.nativeElement.querySelector('.booking-calendar') as HTMLElement;
    fixture.componentInstance.toggleFullscreen();
    fixture.detectChanges();
    expect(calendar.parentElement?.parentElement).toBe(document.body);
    const outlet = calendar.parentElement as HTMLElement;
    fixture.destroy();
    expect(document.body.contains(outlet)).toBe(false);
    expect(fixture.nativeElement.contains(calendar)).toBe(false);
    expect(document.body.contains(calendar)).toBe(false);
  });

  it('does not leave calendars in the page when a fullscreen view is removed and reopened', () => {
    const fixture = TestBed.createComponent(CalendarHostComponent);
    try {
      for (let count = 0; count < 2; count++) {
        fixture.detectChanges();
        const toggle = fixture.nativeElement.querySelector(
          '.calendar-toolbar button[aria-pressed]',
        ) as HTMLButtonElement;
        toggle.click();
        fixture.detectChanges();
        expect(document.querySelectorAll('.booking-calendar.fullscreen').length).toBe(1);
        fixture.componentInstance.show.set(false);
        fixture.detectChanges();
        expect(document.querySelectorAll('.booking-calendar').length).toBe(0);
        fixture.componentInstance.show.set(true);
      }
    } finally {
      fixture.destroy();
    }
  });

  it('opens booking details from the card and closes them with focus restored', async () => {
    const fixture = TestBed.createComponent(AdminBookingsListComponent);
    fixture.componentRef.setInput('bookings', [booking]);
    fixture.componentInstance.weekStart.set(new Date(2030, 0, 7));
    fixture.detectChanges();
    const card = fixture.nativeElement.querySelector('.booking-card') as HTMLButtonElement;
    expect(document.querySelector('#booking-info')).toBeNull();

    card.click();
    fixture.detectChanges();
    await fixture.whenStable();
    const info = document.querySelector('#booking-info') as HTMLElement;
    expect(info).not.toBeNull();
    expect(info.textContent).toContain('Anna Test');
    expect(info.textContent).toContain('2030-01-07');
    expect(info.textContent).toContain('Aflys booking');
    expect(info.getAttribute('aria-modal')).toBeNull();
    expect(fixture.nativeElement.querySelector('.booking-actions')).toBeNull();
    expect(card.getAttribute('aria-expanded')).toBe('true');

    info.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(document.querySelector('#booking-info')).toBeNull();
    expect(document.activeElement).toBe(card);
    expect(card.getAttribute('aria-expanded')).toBe('false');

    card.click();
    fixture.detectChanges();
    (document.querySelector('[aria-label="Luk bookinginformation"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(document.querySelector('#booking-info')).toBeNull();
    expect(document.activeElement).toBe(card);
    fixture.destroy();
  });

  it('opens a full-screen phone booking manager in normal and fullscreen calendars', async () => {
    const originalWidth = window.innerWidth;
    window.innerWidth = 390;
    const fixture = TestBed.createComponent(AdminBookingsListComponent);
    try {
      const today = new Date();
      const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
      fixture.componentRef.setInput('bookings', [{ ...booking, date }]);
      fixture.detectChanges();

      for (const fullscreen of [false, true]) {
        if (fullscreen) {
          fixture.componentInstance.toggleFullscreen();
          fixture.detectChanges();
        }
        const calendar = fullscreen
          ? document.querySelector('.booking-calendar.fullscreen')
          : fixture.nativeElement.querySelector('.booking-calendar');
        const card = calendar.querySelector('.booking-card') as HTMLButtonElement;
        card.click();
        fixture.detectChanges();
        await fixture.whenStable();
        const details = document.querySelector('#booking-info') as HTMLElement;
        const overlay = fixture.debugElement.queryAllNodes(By.directive(CdkConnectedOverlay))[0]
          .injector.get(CdkConnectedOverlay);
        expect(details.classList.contains('phone')).toBe(true);
        expect(details.getAttribute('aria-modal')).toBe('true');
        expect(overlay.hasBackdrop).toBe(true);
        expect(overlay.width).toBe('100vw');
        expect(overlay.height).toBe('100dvh');
        expect(overlay.viewportMargin).toBe(0);
        expect(overlay.origin).toEqual({ x: 0, y: 0 });
        expect(document.activeElement).toBe(details.querySelector('#selected-booking-heading'));
        expect(details.querySelector('input[type="date"]')).not.toBeNull();
        expect(details.querySelector('input[type="time"]')).not.toBeNull();
        expect(details.textContent).toContain('Gem ændring');
        expect(details.textContent).toContain('Aflys booking');
        expect(details.textContent).toContain('Åbn kunde');
        const dateInput = details.querySelector('input[type="date"]') as HTMLInputElement;
        dateInput.value = '2030-01-08';
        dateInput.dispatchEvent(new Event('input'));
        const timeInput = details.querySelector('input[type="time"]') as HTMLInputElement;
        timeInput.value = '10:30';
        timeInput.dispatchEvent(new Event('input'));
        expect(fixture.componentInstance.moveDate()).toBe('2030-01-08');
        expect(fixture.componentInstance.moveTime()).toBe('10:30');
        (details.querySelector('.danger') as HTMLButtonElement).click();
        fixture.detectChanges();
        await fixture.whenStable();
        const confirmation = details.querySelector('[aria-label="Bekræft aflysning"]') as HTMLElement;
        expect(confirmation).not.toBeNull();
        expect(document.activeElement?.textContent?.trim()).toBe('Ja, aflys');
        (Array.from(confirmation.querySelectorAll('button')).find(
          (button) => button.textContent?.trim() === 'Fortryd',
        ) as HTMLButtonElement).click();
        fixture.detectChanges();
        expect(details.querySelector('[aria-label="Bekræft aflysning"]')).toBeNull();
        window.innerWidth = 375;
        window.dispatchEvent(new Event('resize'));
        fixture.detectChanges();
        expect(overlay.origin).toEqual({ x: 0, y: 0 });
        expect(details.textContent).toContain('Anna Test');
        (details.querySelector('[aria-label="Luk bookinginformation"]') as HTMLButtonElement).click();
        fixture.detectChanges();
        expect(document.activeElement).toBe(card);
      }
    } finally {
      fixture.destroy();
      window.innerWidth = originalWidth;
    }
  });

  it('switches the open information box to another booking', () => {
    const fixture = TestBed.createComponent(AdminBookingsListComponent);
    fixture.componentRef.setInput('bookings', [
      booking,
      { ...booking, id: 'two', firstName: 'Bo', date: '2030-01-08' },
    ]);
    fixture.componentInstance.weekStart.set(new Date(2030, 0, 7));
    fixture.detectChanges();
    const cards = fixture.nativeElement.querySelectorAll(
      '.booking-card',
    ) as NodeListOf<HTMLButtonElement>;
    cards[0].click();
    fixture.detectChanges();
    cards[1].dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    cards[1].click();
    fixture.detectChanges();
    expect(document.querySelectorAll('#booking-info').length).toBe(1);
    expect(document.querySelector('#booking-info')?.textContent).toContain('Bo Test');
    expect(cards[0].getAttribute('aria-expanded')).toBe('false');
    expect(cards[1].getAttribute('aria-expanded')).toBe('true');
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    document.body.click();
    fixture.detectChanges();
    expect(document.querySelector('#booking-info')).toBeNull();
    fixture.destroy();
  });

  it('confirms a dragged move before saving the preserved duration', async () => {
    const fixture = TestBed.createComponent(AdminBookingsListComponent);
    fixture.componentRef.setInput('bookings', [booking]);
    const component = fixture.componentInstance;
    component.weekStart.set(new Date(2030, 0, 7));
    fixture.detectChanges();
    expect(component.days()[0].bookings[0].top).toBeCloseTo((195 / 1080) * 100);
    expect(fixture.nativeElement.querySelector('.booking-card').textContent).toContain('Anna');
    const dialog = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
    dialog.showModal = vi.fn();
    dialog.close = vi.fn();
    const drag = { dataTransfer: { setData: vi.fn(), effectAllowed: '' }, preventDefault: vi.fn() };
    component.startDrag(booking, drag as unknown as DragEvent);
    const column = { getBoundingClientRect: () => ({ top: 100, height: 720 }) };
    component.dropOnDay('2030-01-08', {
      preventDefault: vi.fn(),
      currentTarget: column,
      clientY: 100 + 5.5 * 40,
    } as unknown as DragEvent);
    fixture.detectChanges();
    expect(dialog.showModal).toHaveBeenCalledOnce();
    expect(dialog.textContent).toContain('2030-01-08 kl. 11:30');
    expect(dialog.textContent).toContain('2030-01-07 kl. 09:15');
    expect(admin.rescheduleCalendarBooking).not.toHaveBeenCalled();
    const moved = {
      ...booking,
      date: '2030-01-08',
      timePeriod: {
        start: { hour: '11', minute: '30' },
        end: { hour: '12', minute: '30' },
      },
    };
    admin.rescheduleCalendarBooking.mockResolvedValue({ booking: moved, notificationSent: false });
    (dialog.querySelector('.primary') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(dialog.close).toHaveBeenCalledOnce();
    expect(component.pendingMove()).toBeNull();
    expect(admin.rescheduleCalendarBooking).toHaveBeenCalledWith(
      booking,
      moved.date,
      moved.timePeriod,
    );
    expect(facade.updateBooking).toHaveBeenCalledWith(moved);
    expect(toast.open).toHaveBeenCalledWith(
      expect.stringContaining('mailen kunne ikke sendes'),
      'warning',
    );
    fixture.destroy();
  });

  it('dismisses a dragged move without changing the booking or existing edit controls', () => {
    const fixture = TestBed.createComponent(AdminBookingsListComponent);
    fixture.componentRef.setInput('bookings', [booking]);
    const component = fixture.componentInstance;
    component.weekStart.set(new Date(2030, 0, 7));
    fixture.detectChanges();
    const dialog = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
    dialog.showModal = vi.fn();
    dialog.close = vi.fn();
    const card = fixture.nativeElement.querySelector('.booking-card') as HTMLButtonElement;
    const drop = () => {
      component.startDrag(booking, {
        currentTarget: card,
        dataTransfer: { setData: vi.fn(), effectAllowed: '' },
      } as unknown as DragEvent);
      component.dropOnDay('2030-01-08', {
        preventDefault: vi.fn(),
        currentTarget: { getBoundingClientRect: () => ({ top: 0, height: 720 }) },
        clientY: 300,
      } as unknown as DragEvent);
      fixture.detectChanges();
    };

    drop();
    (dialog.querySelector('button:last-child') as HTMLButtonElement).click();
    expect(component.pendingMove()).toBeNull();
    expect(component.selectedId()).toBeNull();
    expect(component.moveDate()).toBe('');
    expect(admin.rescheduleCalendarBooking).not.toHaveBeenCalled();
    expect(facade.updateBooking).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(card);

    drop();
    const escape = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(component.pendingMove()).toBeNull();
    expect(dialog.close).toHaveBeenCalledTimes(2);
    expect(admin.rescheduleCalendarBooking).not.toHaveBeenCalled();
    fixture.destroy();
  });

  it('supports manual moves, rejects invalid end times and reports conflicts without changing state', async () => {
    const fixture = TestBed.createComponent(AdminBookingsListComponent);
    fixture.componentRef.setInput('bookings', [booking]);
    const component = fixture.componentInstance;
    fixture.detectChanges();
    component.selectBooking(booking);
    component.moveTime.set('23:30');
    await component.saveMove();
    expect(admin.rescheduleCalendarBooking).not.toHaveBeenCalled();
    component.moveTime.set('12:15');
    admin.rescheduleCalendarBooking.mockRejectedValue(
      new Error('Tidsrummet overlapper en anden booking'),
    );
    await component.saveMove();
    expect(facade.updateBooking).not.toHaveBeenCalled();
    expect(toast.open).toHaveBeenCalledWith('Tidsrummet overlapper en anden booking', 'error');
    fixture.destroy();
  });

  it('requires confirmation before cancellation and keeps the booking when cancellation fails', async () => {
    const fixture = TestBed.createComponent(AdminBookingsListComponent);
    fixture.componentRef.setInput('bookings', [booking]);
    const component = fixture.componentInstance;
    fixture.detectChanges();
    component.selectBooking(booking);
    await component.cancelBooking();
    expect(admin.cancelCalendarBooking).not.toHaveBeenCalled();
    component.confirmingCancel.set(true);
    admin.cancelCalendarBooking.mockRejectedValueOnce(new Error('Fejl'));
    await component.cancelBooking();
    expect(facade.deleteBooking).not.toHaveBeenCalled();
    expect(toast.open).toHaveBeenCalledWith('Fejl', 'error');
    admin.cancelCalendarBooking.mockResolvedValueOnce({ notificationSent: true });
    await component.cancelBooking();
    expect(facade.deleteBooking).toHaveBeenCalledWith(booking.id);
    expect(component.selectedId()).toBeNull();
    fixture.destroy();
  });
});
