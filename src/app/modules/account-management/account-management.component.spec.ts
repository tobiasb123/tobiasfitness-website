import { ViewportScroller } from '@angular/common';
import { ApplicationRef, Component, input, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { UserProfile } from '@models/auth/interfaces';
import { Booking } from '@models/booking/interfaces';
import { AuthFunctionsService } from '@modules/auth';
import { BehaviorSubject } from 'rxjs';
import { provideRouter, Router, RouterOutlet, withInMemoryScrolling } from '@angular/router';
import { vi } from 'vitest';
import { BookingFacade, BookingFunctionsService } from '../booking';
import moment from '../core/helpers/date-time';
import { ToastService } from '../core/services/toast/toast.service';
import { AccountManagementComponent } from './account-management.component';
import { CustomerProgramsComponent } from './customer-programs/customer-programs.component';

@Component({ selector: 'app-customer-programs', template: '' })
class CustomerProgramsStubComponent {
  readonly customerId = input.required<string>();
}

@Component({ selector: 'app-account-navigation-test', imports: [RouterOutlet], template: '<router-outlet />' })
class AccountNavigationTestComponent {}

describe('AccountManagementComponent bookings', () => {
  beforeEach(() => {
    TestBed.overrideComponent(AccountManagementComponent, {
      remove: { imports: [CustomerProgramsComponent] },
      add: { imports: [CustomerProgramsStubComponent] },
    });
  });
  const profile: UserProfile = {
    uid: 'user-1',
    email: 'user@example.com',
    firstName: 'First',
    lastName: 'Last',
    age: 30,
    phoneNumber: '',
    address: { street: '', postalCode: 1234, city: '' },
  };
  const booking = (id: string, uid: string, date: string): Booking => ({
    id,
    uid,
    date,
    firstName: '',
    lastName: '',
    email: '',
    phoneNumber: '',
    service: '',
    timePeriod: { start: { hour: '09', minute: '00' }, end: { hour: '10', minute: '00' } },
  });

  it('navigates to each account section, including repeated clicks on the same link', async () => {
    await TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'account-management', component: AccountManagementComponent },
          { path: 'profile/bookings', component: AccountManagementComponent },
        ], withInMemoryScrolling({ anchorScrolling: 'enabled' })),
        { provide: AuthFunctionsService, useValue: { currentUserProfile: signal(undefined) } },
        { provide: BookingFacade, useValue: { getBookings: () => new BehaviorSubject([]) } },
        {
          provide: BookingFunctionsService,
          useValue: {
            getBookingAvailability: vi.fn().mockResolvedValue({ timePeriods: [], blockedDays: [], dateBlocks: [] }),
            getBookedSlots: vi.fn().mockResolvedValue([]),
            getMyFees: vi.fn().mockResolvedValue([]),
            getMyPayments: vi.fn().mockResolvedValue([]),
          },
        },
        { provide: ToastService, useValue: { open: vi.fn() } },
      ],
    }).compileComponents();

    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const root = document.createElement('div');
    document.body.appendChild(root);
    const rootRef = TestBed.inject(ApplicationRef).bootstrap(AccountNavigationTestComponent, root);
    try {
      const router = TestBed.inject(Router);
      const scroller = TestBed.inject(ViewportScroller);
      const scrollToAnchor = vi.spyOn(scroller, 'scrollToAnchor');
      const sections = ['profile-section', 'bookings-section', 'programs-section', 'fees-section', 'booking-history'];
      await router.navigateByUrl('/account-management?from=test');
      rootRef.changeDetectorRef.detectChanges();
      const links = root.querySelectorAll<HTMLAnchorElement>('.account-navigation a');

      expect(links).toHaveLength(sections.length);
      for (const [index, section] of sections.entries()) {
        expect(links[index].getAttribute('href')).toBe(`/account-management?from=test#${section}`);
        links[index].click();
        await vi.waitFor(() => {
          expect(router.url).toBe(`/account-management?from=test#${section}`);
          expect(scrollToAnchor).toHaveBeenLastCalledWith(section);
          expect(document.activeElement?.id).toBe(section);
        });
      }

      scrollToAnchor.mockClear();
      links[links.length - 1].click();
      await vi.waitFor(() => {
        expect(scrollToAnchor).toHaveBeenCalledWith('booking-history');
        expect(document.activeElement?.id).toBe('booking-history');
      });

      await router.navigateByUrl('/profile/bookings?from=test');
      rootRef.changeDetectorRef.detectChanges();
      const bookingsLink = root.querySelector<HTMLAnchorElement>('.account-navigation a[fragment="bookings-section"]');
      expect(bookingsLink?.getAttribute('href')).toBe('/profile/bookings?from=test#bookings-section');
      scrollToAnchor.mockClear();
      bookingsLink!.click();
      await vi.waitFor(() => {
        expect(router.url).toBe('/profile/bookings?from=test#bookings-section');
        expect(scrollToAnchor).toHaveBeenLastCalledWith('bookings-section');
        expect(document.activeElement?.id).toBe('bookings-section');
      });
    } finally {
      rootRef.destroy();
      root.remove();
      scrollTo.mockRestore();
    }
  });

  it('subscribes once, updates for profile changes and unsubscribes on destroy', async () => {
    const currentUserProfile = signal<UserProfile | undefined>(undefined);
    const dateInDays = (days: number) => moment().add(days, 'days').format('YYYY-MM-DD');
    const bookings = new BehaviorSubject<Booking[]>([
      booking('later', 'user-1', dateInDays(20)),
      booking('other', 'user-2', dateInDays(5)),
      booking('earlier', 'user-1', dateInDays(10)),
    ]);
    const getBookings = vi.fn(() => bookings.asObservable());
    const updateDetails = vi.fn().mockResolvedValue({ ...profile, firstName: 'Updated' });

    await TestBed.configureTestingModule({
      imports: [AccountManagementComponent],
      providers: [
        provideRouter([]),
        { provide: AuthFunctionsService, useValue: { currentUserProfile, updateDetails } },
        { provide: BookingFacade, useValue: { getBookings } },
        {
          provide: BookingFunctionsService,
          useValue: {
            getBookingAvailability: vi.fn().mockResolvedValue({ timePeriods: [], blockedDays: [], dateBlocks: [] }),
            getBookedSlots: vi.fn().mockResolvedValue([]),
          },
        },
        { provide: ToastService, useValue: { open: vi.fn() } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(AccountManagementComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(getBookings).not.toHaveBeenCalled();

    currentUserProfile.set(profile);
    fixture.detectChanges();

    const programsSection = fixture.nativeElement.querySelector('#programs-section');
    expect(programsSection.querySelector('app-customer-programs')).not.toBeNull();
    expect(programsSection.querySelector('#contracts-section a').getAttribute('href')).toBe('/profile/contracts');

    expect(fixture.componentInstance.bookings().map((item) => item.id)).toEqual([
      'earlier',
      'later',
    ]);
    await fixture.componentInstance.onSubmit();
    fixture.detectChanges();
    expect(getBookings).toHaveBeenCalledTimes(1);
    expect(bookings.observers).toHaveLength(1);

    currentUserProfile.set({ ...profile, uid: 'user-2' });
    fixture.detectChanges();
    expect(fixture.componentInstance.bookings().map((item) => item.id)).toEqual(['other']);
    bookings.next([booking('new', 'user-2', dateInDays(30))]);
    expect(fixture.componentInstance.bookings().map((item) => item.id)).toEqual(['new']);
    currentUserProfile.set(undefined);
    fixture.detectChanges();
    expect(fixture.componentInstance.bookings()).toEqual([]);
    expect(fixture.nativeElement.querySelector('#contracts-section a')).not.toBeNull();
    expect(getBookings).toHaveBeenCalledTimes(1);

    fixture.destroy();
    expect(bookings.observers).toHaveLength(0);
  });

  it('shows only today and future dates and refreshes across Copenhagen midnight', async () => {
    const currentUserProfile = signal<UserProfile | undefined>(profile);
    const bookings = new BehaviorSubject<Booking[]>([
      booking('past', 'user-1', '2026-03-27'),
      booking('today', 'user-1', '2026-03-28'),
      booking('tomorrow', 'user-1', '2026-03-29'),
      booking('later', 'user-1', '2026-03-30'),
      booking('other', 'user-2', '2026-03-30'),
      booking('invalid', 'user-1', '2099-99-99'),
    ]);
    await TestBed.configureTestingModule({
      imports: [AccountManagementComponent],
      providers: [
        provideRouter([]),
        { provide: AuthFunctionsService, useValue: { currentUserProfile } },
        { provide: BookingFacade, useValue: { getBookings: () => bookings.asObservable() } },
        {
          provide: BookingFunctionsService,
          useValue: {
            getBookingAvailability: vi.fn().mockResolvedValue({ timePeriods: [], blockedDays: [], dateBlocks: [] }),
            getBookedSlots: vi.fn().mockResolvedValue([]),
          },
        },
        { provide: ToastService, useValue: { open: vi.fn() } },
      ],
    }).compileComponents();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-28T22:59:00Z'));
    const fixture = TestBed.createComponent(AccountManagementComponent);
    try {
      fixture.detectChanges();
      expect(fixture.componentInstance.bookings().map((item) => item.id)).toEqual([
        'today', 'tomorrow', 'later',
      ]);
      expect(fixture.nativeElement.querySelector('#reschedule-date-past')).toBeNull();
      expect(fixture.nativeElement.querySelector('#reschedule-date-today')).not.toBeNull();

      vi.advanceTimersByTime(60_000);
      fixture.detectChanges();
      expect(fixture.componentInstance.bookings().map((item) => item.id)).toEqual([
        'tomorrow', 'later',
      ]);
      vi.advanceTimersByTime(23 * 60 * 60 * 1000 - 1);
      expect(fixture.componentInstance.bookings().map((item) => item.id)).toEqual([
        'tomorrow', 'later',
      ]);
      vi.advanceTimersByTime(1);
      fixture.detectChanges();
      expect(fixture.componentInstance.bookings().map((item) => item.id)).toEqual(['later']);

      vi.setSystemTime(new Date('2026-03-31T12:00:00Z'));
      document.dispatchEvent(new Event('visibilitychange'));
      fixture.detectChanges();
      expect(fixture.componentInstance.bookings()).toEqual([]);
      expect(fixture.nativeElement.querySelector('.empty-state')?.textContent).toContain(
        'Du har ingen kommende bookinger.',
      );
    } finally {
      fixture.destroy();
      vi.useRealTimers();
    }
  });

  it('disables rescheduling on schedule failure and allows retrying', async () => {
    const getBookingAvailability = vi.fn()
      .mockRejectedValueOnce(new Error('Unavailable'))
      .mockResolvedValue({ timePeriods: [], blockedDays: [], dateBlocks: [] });
    await TestBed.configureTestingModule({
      imports: [AccountManagementComponent],
      providers: [
        provideRouter([]),
        { provide: AuthFunctionsService, useValue: { currentUserProfile: signal(undefined) } },
        { provide: BookingFacade, useValue: { getBookings: () => new BehaviorSubject([]) } },
        {
          provide: BookingFunctionsService,
          useValue: {
            getBookingAvailability,
            getBookedSlots: vi.fn().mockResolvedValue([]),
            getMyFees: vi.fn().mockResolvedValue([]),
            getMyPayments: vi.fn().mockResolvedValue([]),
          },
        },
        { provide: ToastService, useValue: { open: vi.fn() } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(AccountManagementComponent);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.rescheduleScheduleLoading()).toBe(false));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain(
      'Ledige tider kunne ikke hentes',
    );
    await fixture.componentInstance.loadRescheduleSchedule();
    fixture.detectChanges();
    expect(fixture.componentInstance.rescheduleScheduleError()).toBe('');
    expect(getBookingAvailability).toHaveBeenCalledTimes(2);
    fixture.destroy();
  });

  it('offers only available times and clears a selection that becomes unavailable', async () => {
    const date = moment().add(14, 'days').format('YYYY-MM-DD');
    const blockedDate = moment(date).add(1, 'day').format('YYYY-MM-DD');
    const blockedDay = moment(date).add(2, 'days');
    const partiallyBlockedDate = moment(date).add(3, 'days').format('YYYY-MM-DD');
    const item = booking('one', 'user-1', '2099-01-01');
    const periods = [
      { start: { hour: '09', minute: '00' }, end: { hour: '10', minute: '00' } },
      { start: { hour: '10', minute: '00' }, end: { hour: '11', minute: '00' } },
      { start: { hour: '11', minute: '00' }, end: { hour: '12', minute: '00' } },
    ];
    const occupied = {
      date, timePeriod: { start: { hour: '09', minute: '30' }, end: { hour: '10', minute: '30' } },
    };
    const getBookedSlots = vi.fn()
      .mockResolvedValueOnce([occupied])
      .mockResolvedValueOnce([occupied, { date, timePeriod: periods[2] }])
      .mockRejectedValueOnce(new Error('Unavailable'));
    await TestBed.configureTestingModule({
      imports: [AccountManagementComponent],
      providers: [
        provideRouter([]),
        { provide: AuthFunctionsService, useValue: { currentUserProfile: signal(profile) } },
        { provide: BookingFacade, useValue: { getBookings: () => new BehaviorSubject([item]) } },
        {
          provide: BookingFunctionsService,
          useValue: {
            getBookingAvailability: vi.fn().mockResolvedValue({
              timePeriods: periods,
              blockedDays: [blockedDay.day()],
              dateBlocks: [
                { date: blockedDate, timePeriod: null },
                { date: partiallyBlockedDate, timePeriod: occupied.timePeriod },
              ],
            }),
            getBookedSlots,
          },
        },
        { provide: ToastService, useValue: { open: vi.fn() } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(AccountManagementComponent);
    try {
      fixture.detectChanges();
      await vi.waitFor(() => expect(fixture.componentInstance.rescheduleScheduleLoading()).toBe(false));
      const component = fixture.componentInstance;
      fixture.detectChanges();
      const trigger = fixture.nativeElement.querySelector('#reschedule-date-one') as HTMLButtonElement;
      trigger.click();
      fixture.detectChanges();
      if (date.slice(0, 7) !== component.minimumRescheduleDate().slice(0, 7)) {
        fixture.nativeElement.querySelector('[aria-label="Næste måned"]').click();
        fixture.detectChanges();
      }
      const availableDate = fixture.nativeElement.querySelector(`[data-date="${date}"]`) as HTMLButtonElement;
      expect(availableDate.disabled).toBe(false);
      availableDate.click();
      fixture.detectChanges();
      expect(component.getRescheduleSelection(item).date).toBe(date);
      expect(component.getAvailableRescheduleTimes(date)).toEqual(['11:00 - 12:00']);
      expect(component.getAvailableRescheduleTimes(blockedDate)).toEqual([]);
      expect(component.getAvailableRescheduleTimes(blockedDay.format('YYYY-MM-DD'))).toEqual([]);
      expect(component.getAvailableRescheduleTimes(partiallyBlockedDate)).toEqual(['11:00 - 12:00']);
      expect(component.getAvailableRescheduleTimes(moment().add(1, 'day').format('YYYY-MM-DD'))).toEqual([]);
      const select = fixture.nativeElement.querySelector('#reschedule-time-one') as HTMLSelectElement;
      expect(Array.from(select.options).map((option) => option.value)).toEqual(['', '11:00 - 12:00']);
      component.updateRescheduleSelection(item, 'time', '11:00 - 12:00');
      trigger.click();
      fixture.detectChanges();
      await component.loadRescheduleSchedule();
      fixture.detectChanges();
      expect(component.getRescheduleSelection(item).time).toBe('');
      expect(fixture.nativeElement.querySelector(`[data-date="${date}"]`).disabled).toBe(true);
      expect(fixture.nativeElement.querySelector('.reschedule-button').disabled).toBe(true);
      expect(fixture.nativeElement.textContent).toContain('Der er ingen ledige tider på den valgte dato.');
      await component.loadRescheduleSchedule();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('#reschedule-date-one').disabled).toBe(true);
      expect(fixture.nativeElement.querySelector('.reschedule-button').disabled).toBe(true);
      expect(fixture.nativeElement.textContent).toContain('Ledige tider kunne ikke hentes');
    } finally {
      fixture.destroy();
    }
  });

  it('previews and confirms rescheduling before submitting the server-checked original time', async () => {
    const item = { ...booking('one', 'user-1', '2099-01-01'), status: 'awaiting_contract' as const };
    const original = {
      date: '2099-01-02',
      timePeriod: { start: { hour: '11', minute: '00' }, end: { hour: '12', minute: '00' } },
    };
    let resolvePreview!: (value: {
      feeOre: number; hoursUntilStart: number; thresholdHours: number;
      bookingDate: string; bookingTimePeriod: Booking['timePeriod'];
    }) => void;
    const preview = new Promise<{
      feeOre: number; hoursUntilStart: number; thresholdHours: number;
      bookingDate: string; bookingTimePeriod: Booking['timePeriod'];
    }>((resolve) => { resolvePreview = resolve; });
    const calculateCancellationFee = vi.fn().mockReturnValue(preview);
    const rescheduleBooking = vi.fn().mockResolvedValue({
      id: item.id, date: '2099-01-03', timePeriod: original.timePeriod, feeOre: 0,
    });
    const confirmDialog = vi.spyOn(globalThis, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    const toast = { open: vi.fn() };
    await TestBed.configureTestingModule({
      imports: [AccountManagementComponent],
      providers: [
        provideRouter([]),
        { provide: AuthFunctionsService, useValue: { currentUserProfile: signal(profile) } },
        { provide: BookingFacade, useValue: { getBookings: () => new BehaviorSubject([item]) } },
        {
          provide: BookingFunctionsService,
          useValue: {
            getBookingAvailability: vi.fn().mockResolvedValue({
              timePeriods: [original.timePeriod], blockedDays: [], dateBlocks: [],
            }),
            getBookedSlots: vi.fn().mockResolvedValue([]),
            calculateCancellationFee,
            rescheduleBooking,
          },
        },
        { provide: ToastService, useValue: toast },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(AccountManagementComponent);
    try {
      fixture.detectChanges();
      await vi.waitFor(() => expect(fixture.componentInstance.rescheduleScheduleLoading()).toBe(false));
      const component = fixture.componentInstance;
      component.updateRescheduleSelection(item, 'date', '2099-01-03');
      component.updateRescheduleSelection(item, 'time', '11:00 - 12:00');
      const firstAttempt = component.sendRescheduleMail(item);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.booking-badge').textContent).toContain('Afventer aftale');
      expect(fixture.nativeElement.querySelector('.booking-badge').textContent).not.toContain('Bekræftet');
      expect(fixture.nativeElement.querySelector('#booking-history').textContent).toContain('Afventer aftale');
      expect(fixture.nativeElement.querySelector('#reschedule-date-one').disabled).toBe(true);
      expect(fixture.nativeElement.querySelector('#reschedule-time-one').disabled).toBe(true);
      void component.sendRescheduleMail(item);
      expect(calculateCancellationFee).toHaveBeenCalledOnce();
      resolvePreview({
        feeOre: 0, hoursUntilStart: 48, thresholdHours: 24,
        bookingDate: original.date, bookingTimePeriod: original.timePeriod,
      });
      await firstAttempt;
      expect(confirmDialog).toHaveBeenCalledWith(expect.stringContaining('02-01-2099 11:00 - 12:00'));
      expect(confirmDialog).toHaveBeenCalledWith(expect.stringContaining('03-01-2099 11:00 - 12:00'));
      expect(confirmDialog).toHaveBeenCalledWith(expect.stringContaining('Der beregnes ikke gebyr.'));
      expect(rescheduleBooking).not.toHaveBeenCalled();
      expect(component.pendingBookingRequests()[item.id]).toBeUndefined();

      await component.sendRescheduleMail(item);
      expect(rescheduleBooking).toHaveBeenCalledOnce();
      expect(rescheduleBooking).toHaveBeenCalledWith(item.id, '2099-01-03', '11:00 - 12:00', original);
      expect(component.bookings()[0].status).toBe('awaiting_contract');
      expect(component.bookings()[0].date).toBe('2099-01-03');
      toast.open.mockClear();
      confirmDialog.mockReturnValue(true);
      rescheduleBooking.mockResolvedValueOnce({
        id: item.id, date: '2099-01-04', timePeriod: original.timePeriod, feeOre: 0,
        notificationWarning: 'Din booking er ombooket, men bekræftelsesmailen kunne ikke sendes.',
      });
      component.updateRescheduleSelection(item, 'date', '2099-01-04');
      component.updateRescheduleSelection(item, 'time', '11:00 - 12:00');
      await component.sendRescheduleMail(item);
      expect(component.bookings()[0].date).toBe('2099-01-04');
      expect(toast.open).toHaveBeenCalledOnce();
      expect(toast.open).toHaveBeenCalledWith(
        'Din booking er ombooket, men bekræftelsesmailen kunne ikke sendes.', 'warning',
      );
    } finally {
      fixture.destroy();
      confirmDialog.mockRestore();
    }
  });

  it('does not request confirmation or reschedule when the fee preview fails', async () => {
    const item = booking('one', 'user-1', '2099-01-01');
    const toast = { open: vi.fn() };
    const rescheduleBooking = vi.fn();
    const confirmDialog = vi.spyOn(globalThis, 'confirm');
    await TestBed.configureTestingModule({
      imports: [AccountManagementComponent],
      providers: [
        provideRouter([]),
        { provide: AuthFunctionsService, useValue: { currentUserProfile: signal(profile) } },
        { provide: BookingFacade, useValue: { getBookings: () => new BehaviorSubject([item]) } },
        {
          provide: BookingFunctionsService,
          useValue: {
            getBookingAvailability: vi.fn().mockResolvedValue({
              timePeriods: [item.timePeriod], blockedDays: [], dateBlocks: [],
            }),
            getBookedSlots: vi.fn().mockResolvedValue([]),
            calculateCancellationFee: vi.fn().mockRejectedValue(new Error('Kontakt TBFitness')),
            rescheduleBooking,
          },
        },
        { provide: ToastService, useValue: toast },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(AccountManagementComponent);
    try {
      fixture.detectChanges();
      await vi.waitFor(() => expect(fixture.componentInstance.rescheduleScheduleLoading()).toBe(false));
      fixture.componentInstance.updateRescheduleSelection(item, 'date', '2099-01-03');
      fixture.componentInstance.updateRescheduleSelection(item, 'time', '09:00 - 10:00');
      await fixture.componentInstance.sendRescheduleMail(item);
      expect(confirmDialog).not.toHaveBeenCalled();
      expect(rescheduleBooking).not.toHaveBeenCalled();
      expect(toast.open).toHaveBeenCalledWith('Kontakt TBFitness', 'error');
      expect(fixture.componentInstance.pendingBookingRequests()[item.id]).toBeUndefined();
    } finally {
      fixture.destroy();
      confirmDialog.mockRestore();
    }
  });

  it('prevents duplicate profile saves and re-enables saving after failure', async () => {
    let rejectSave: (error: Error) => void;
    const pending = new Promise<never>((_, reject) => {
      rejectSave = reject;
    });
    const updateDetails = vi.fn().mockReturnValue(pending);
    const toast = { open: vi.fn() };
    await TestBed.configureTestingModule({
      imports: [AccountManagementComponent],
      providers: [
        provideRouter([]),
        {
          provide: AuthFunctionsService,
          useValue: { currentUserProfile: signal(profile), updateDetails },
        },
        { provide: BookingFacade, useValue: { getBookings: () => new BehaviorSubject([]) } },
        {
          provide: BookingFunctionsService,
          useValue: {
            getBookingAvailability: vi.fn().mockResolvedValue({ timePeriods: [], blockedDays: [], dateBlocks: [] }),
            getBookedSlots: vi.fn().mockResolvedValue([]),
          },
        },
        { provide: ToastService, useValue: toast },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(AccountManagementComponent);
    fixture.detectChanges();
    void fixture.componentInstance.onSubmit();
    void fixture.componentInstance.onSubmit();
    fixture.detectChanges();
    expect(updateDetails).toHaveBeenCalledOnce();
    expect(fixture.nativeElement.querySelector('.save-button').disabled).toBe(true);
    expect(fixture.nativeElement.querySelector('[role="status"]').textContent).toContain('Gemmer');
    rejectSave(new Error('Unavailable'));
    await vi.waitFor(() => expect(fixture.componentInstance.isSavingProfile()).toBe(false));
    expect(toast.open).toHaveBeenCalledWith('Bruger kunne ikke gemmes', 'error');
    fixture.destroy();
  });
});
