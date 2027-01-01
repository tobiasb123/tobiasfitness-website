import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { UserProfile } from '@models/auth/interfaces';
import { AuthFunctionsService } from '@modules/auth';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { ToastService } from '../../core/services/toast/toast.service';
import { BookingFunctionsService } from '../services/booking-functions/booking-functions.service';
import { BookingFacade } from '../store/booking.facade';
import { ServicesFacade } from '../store/services.facade';
import { BookingComponent } from './booking.component';

describe('BookingComponent booking availability', () => {
  const profile: UserProfile = {
    uid: 'user-1',
    firstName: 'First',
    lastName: 'Last',
    email: 'user@example.com',
    age: 30,
    phoneNumber: '',
    address: { street: '', postalCode: 1234, city: '' },
  };
  const availability = {
    blockedDays: [3],
    timePeriods: [{ start: { hour: '09', minute: '00' }, end: { hour: '10', minute: '00' } }],
  };

  it.each(['availability', 'slots'])(
    'blocks booking when %s loading fails and enables it after retry',
    async (failedRequest) => {
      vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
      const getBookingAvailability = vi.fn().mockResolvedValue(availability);
      const getBookedSlots = vi.fn().mockResolvedValue([]);
      if (failedRequest === 'availability') {
        getBookingAvailability.mockRejectedValueOnce(new Error('Unavailable'));
      } else {
        getBookedSlots.mockRejectedValueOnce(new Error('Unavailable'));
      }
      const savedBooking = {
        id: 'booking-1',
        uid: profile.uid,
        date: '2026-12-01',
        timePeriod: availability.timePeriods[0],
        ...(failedRequest === 'availability' ? {
          notificationWarning: 'Din booking er registreret, men en bookingmail kunne ikke sendes.',
        } : {}),
      };
      let resolveBooking: (value: typeof savedBooking) => void;
      const pendingBooking = new Promise<typeof savedBooking>((resolve) => {
        resolveBooking = resolve;
      });
      const newBooking = vi.fn().mockReturnValue(pendingBooking);
      const reserveBookingSlot = vi.fn().mockResolvedValue({
        id: 'reservation-1',
        expiresAt: '2026-12-01T10:15:00.000Z',
      });
      const bookingFacade = { newBooking: vi.fn() };
      const toast = { open: vi.fn() };
      await TestBed.configureTestingModule({
        imports: [BookingComponent],
        providers: [
          provideRouter([]),
          { provide: AuthFunctionsService, useValue: { currentUserProfile: signal(profile) } },
          {
            provide: BookingFunctionsService,
            useValue: {
              getBookingAvailability,
              getBookedSlots,
              reserveBookingSlot,
              releaseBookingReservation: vi.fn().mockResolvedValue({ id: 'reservation-1', success: true }),
              newBooking,
            },
          },
          { provide: BookingFacade, useValue: bookingFacade },
          {
            provide: ServicesFacade,
            useValue: {
              getServices: () => of([]),
              isLoadingServices: () => of(false),
              getLoadingServicesError: () => of(''),
            },
          },
          { provide: ToastService, useValue: toast },
        ],
      }).compileComponents();
      const fixture = TestBed.createComponent(BookingComponent);
      document.body.appendChild(fixture.nativeElement);
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
      if (failedRequest === 'availability') {
        navigate.mockResolvedValue(false);
      } else {
        navigate.mockRejectedValue(new Error('Navigation failed'));
        vi.spyOn(console, 'error').mockImplementation(() => {});
      }
      fixture.detectChanges();
      const component = fixture.componentInstance;
      await vi.waitFor(() =>
        expect(component.scheduleError()).toBe('Bookingstiderne kunne ikke hentes. Prøv igen.'),
      );
      component.serviceControl.setValue('Training');
      component.dateControl.setValue('2026-12-01');
      component.timeControl.setValue('09:00 - 10:00');
      component.goToSchedule();
      fixture.detectChanges();

      expect(component.scheduleError()).toBe('Bookingstiderne kunne ikke hentes. Prøv igen.');
      expect(component.currentStep()).toBe('schedule');
      expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain(
        'Bookingstiderne kunne ikke hentes',
      );
      expect(fixture.nativeElement.querySelector('#submit-button')).toBeNull();
      component.onSubmit(new Event('submit') as SubmitEvent);
      expect(newBooking).not.toHaveBeenCalled();

      const buttons = fixture.nativeElement.querySelectorAll('[role="alert"] button');
      buttons[1].click();
      expect(component.currentStep()).toBe('service');
      component.goToSchedule();
      fixture.nativeElement.querySelector('[role="alert"] button').click();
      void component.loadSchedule();
      fixture.detectChanges();
      await vi.waitFor(() => expect(component.scheduleLoading()).toBe(false));
      fixture.detectChanges();
      expect(getBookingAvailability).toHaveBeenCalledTimes(2);
      expect(getBookedSlots).toHaveBeenCalledTimes(2);
      expect(fixture.nativeElement.querySelector('#submit-button')).not.toBeNull();

      component.onSubmit(new Event('submit') as SubmitEvent);
      component.onSubmit(new Event('submit') as SubmitEvent);
      fixture.detectChanges();
      await vi.waitFor(() => expect(newBooking).toHaveBeenCalledOnce());
      expect(fixture.nativeElement.querySelector('#submit-button').disabled).toBe(true);
      expect(fixture.nativeElement.querySelector('[role="status"]').textContent).toContain(
        'Booker',
      );
      resolveBooking(savedBooking);
      await vi.waitFor(() => expect(bookingFacade.newBooking).toHaveBeenCalledOnce());
      await vi.waitFor(() => expect(component.isBooking()).toBe(false));
      expect(newBooking).toHaveBeenCalledWith(
        expect.objectContaining({
          uid: profile.uid,
          date: '2026-12-01',
          timePeriod: availability.timePeriods[0],
        }),
      );
      expect(bookingFacade.newBooking).toHaveBeenCalledOnce();
      expect(toast.open).toHaveBeenCalledWith(
        failedRequest === 'availability'
          ? 'Din booking er registreret, men en bookingmail kunne ikke sendes.'
          : 'Din booking er registreret',
        failedRequest === 'availability' ? 'warning' : 'success',
      );
      await vi.waitFor(() => expect(component.navigationError()).not.toBe(''));
      fixture.detectChanges();
      expect(navigate).toHaveBeenCalledWith(['/booking/confirmation', 'booking-1']);
      expect(fixture.nativeElement.querySelector('form')).toBeNull();
      expect(fixture.nativeElement.querySelector('#confirmation-heading').textContent).toContain(
        'Din booking er bekræftet!',
      );
      expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain(
        'Bekræftelsessiden kunne ikke åbnes',
      );
      expect(document.activeElement).toBe(fixture.nativeElement.querySelector('#confirmation-heading'));
      component.onSubmit(new Event('submit') as SubmitEvent);
      expect(newBooking).toHaveBeenCalledOnce();
      fixture.destroy();
      fixture.nativeElement.remove();
      vi.restoreAllMocks();
    },
  );

  it('requires and includes a description for special meeting bookings', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const newBooking = vi.fn().mockResolvedValue({
      id: 'booking-2',
      uid: profile.uid,
      date: '2027-01-05',
      timePeriod: availability.timePeriods[0],
    });
    const reserveBookingSlot = vi.fn().mockResolvedValue({
      id: 'reservation-2',
      expiresAt: '2027-01-05T10:15:00.000Z',
    });
    const bookingFacade = { newBooking: vi.fn() };
    await TestBed.configureTestingModule({
      imports: [BookingComponent],
      providers: [
        provideRouter([]),
        { provide: AuthFunctionsService, useValue: { currentUserProfile: signal(profile) } },
        {
          provide: BookingFunctionsService,
          useValue: {
            getBookingAvailability: vi.fn().mockResolvedValue(availability),
            getBookedSlots: vi.fn().mockResolvedValue([]),
            reserveBookingSlot,
            releaseBookingReservation: vi.fn().mockResolvedValue({ id: 'reservation-2', success: true }),
            newBooking,
          },
        },
        { provide: BookingFacade, useValue: bookingFacade },
        {
          provide: ServicesFacade,
          useValue: {
            getServices: () => of([]),
            isLoadingServices: () => of(false),
            getLoadingServicesError: () => of(''),
          },
        },
        { provide: ToastService, useValue: { open: vi.fn() } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(BookingComponent);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    await vi.waitFor(() => expect(component.scheduleLoading()).toBe(false));
    expect(component.serviceFormComponents().map((service) => service.title)).toContain(
      'Særligt møde',
    );

    const specialService = component.serviceFormComponents().find(
      (service) => service.id === 'special-meeting',
    );
    if (!specialService) {
      throw new Error('The special meeting service should be available');
    }
    const serviceButton = fixture.nativeElement.querySelector('.service-card') as HTMLButtonElement;
    expect(serviceButton.type).toBe('button');
    expect(serviceButton.getAttribute('aria-pressed')).toBe('false');
    serviceButton.click();
    fixture.detectChanges();
    expect(serviceButton.getAttribute('aria-pressed')).toBe('true');
    expect(fixture.nativeElement.querySelector('#service-description')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('#booking-program-months')).toBeNull();
    component.dateControl.setValue('2027-01-05');
    component.timeControl.setValue('09:00 - 10:00');
    component.goToSchedule();
    component.serviceDescriptionControl.setValue('   ');
    component.goToSchedule();
    fixture.detectChanges();
    expect(component.currentStep()).toBe('service');
    expect(fixture.nativeElement.querySelector('#service-description-error').textContent).toContain(
      'Beskriv venligst',
    );
    component.onSubmit(new Event('submit') as SubmitEvent);
    expect(newBooking).not.toHaveBeenCalled();

    component.serviceDescriptionControl.setValue('I need help with my training plan.');
    component.goToSchedule();
    expect(component.currentStep()).toBe('schedule');
    component.onSubmit(new Event('submit') as SubmitEvent);
    await vi.waitFor(() => expect(bookingFacade.newBooking).toHaveBeenCalledOnce());
    expect(newBooking).toHaveBeenCalledWith(
      expect.objectContaining({
        service: 'Særligt møde',
        serviceDescription: 'I need help with my training plan.',
      }),
    );
    expect(newBooking.mock.calls[0][0].programSelection).toBeUndefined();
    fixture.destroy();
    vi.restoreAllMocks();
  });

  it('keeps the form open and releases the reservation if booking fails', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const releaseBookingReservation = vi.fn().mockResolvedValue({ id: 'reservation-3', success: true });
    const toast = { open: vi.fn() };
    await TestBed.configureTestingModule({
      imports: [BookingComponent],
      providers: [
        provideRouter([]),
        { provide: AuthFunctionsService, useValue: { currentUserProfile: signal(profile) } },
        {
          provide: BookingFunctionsService,
          useValue: {
            getBookingAvailability: vi.fn().mockResolvedValue(availability),
            getBookedSlots: vi.fn().mockResolvedValue([]),
            reserveBookingSlot: vi.fn().mockResolvedValue({ id: 'reservation-3' }),
            releaseBookingReservation,
            newBooking: vi.fn().mockRejectedValue(new Error('Booking fejlede')),
          },
        },
        { provide: BookingFacade, useValue: { newBooking: vi.fn() } },
        {
          provide: ServicesFacade,
          useValue: {
            getServices: () => of([]),
            isLoadingServices: () => of(false),
            getLoadingServicesError: () => of(''),
          },
        },
        { provide: ToastService, useValue: toast },
      ],
    }).compileComponents();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
    const fixture = TestBed.createComponent(BookingComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    await vi.waitFor(() => expect(component.scheduleLoading()).toBe(false));
    component.serviceControl.setValue('Training');
    component.dateControl.setValue('2027-01-05');
    component.timeControl.setValue('09:00 - 10:00');
    component.onSubmit(new Event('submit') as SubmitEvent);
    expect(component.currentStep()).toBe('schedule');
    expect(releaseBookingReservation).not.toHaveBeenCalled();
    component.onSubmit(new Event('submit') as SubmitEvent);
    await vi.waitFor(() => expect(toast.open).toHaveBeenCalledWith('Booking fejlede', 'error'));
    fixture.detectChanges();
    expect(releaseBookingReservation).toHaveBeenCalledWith('reservation-3');
    expect(navigate).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('form')).not.toBeNull();
    expect(component.confirmedBooking()).toBeNull();
    fixture.destroy();
    vi.restoreAllMocks();
  });

  it('shows and submits a standard price estimate for selected program preferences', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const newBooking = vi.fn().mockResolvedValue({
      id: 'priced-booking', uid: profile.uid, date: '2027-01-01', timePeriod: availability.timePeriods[0],
    });
    await TestBed.configureTestingModule({
      imports: [BookingComponent],
      providers: [
        provideRouter([]),
        { provide: AuthFunctionsService, useValue: { currentUserProfile: signal(profile) } },
        { provide: BookingFunctionsService, useValue: {
          getBookingAvailability: vi.fn().mockResolvedValue(availability),
          getBookedSlots: vi.fn().mockResolvedValue([]),
          reserveBookingSlot: vi.fn().mockResolvedValue({ id: 'reservation-price' }),
          newBooking,
        } },
        { provide: BookingFacade, useValue: { newBooking: vi.fn() } },
        { provide: ServicesFacade, useValue: {
          getServices: () => of([]),
          isLoadingServices: () => of(false),
          getLoadingServicesError: () => of(''),
        } },
        { provide: ToastService, useValue: { open: vi.fn() } },
      ],
    }).compileComponents();
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(BookingComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    await vi.waitFor(() => expect(component.scheduleLoading()).toBe(false));
    component.onServiceSelected({
      id: 'training', title: 'Træning', time: '60 min.', price: '500 kr.', description: '', image: '',
    });
    fixture.detectChanges();
    const monthsSlider = fixture.nativeElement.querySelector('#booking-program-months-slider') as HTMLInputElement;
    const sessionsSlider = fixture.nativeElement.querySelector('#booking-program-sessions-slider') as HTMLInputElement;
    const monthsInput = fixture.nativeElement.querySelector('#booking-program-months') as HTMLInputElement;
    const sessionsInput = fixture.nativeElement.querySelector('#booking-program-sessions') as HTMLInputElement;
    monthsSlider.value = '6';
    monthsSlider.dispatchEvent(new Event('input'));
    sessionsSlider.value = '3';
    sessionsSlider.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(monthsInput.value).toBe('6');
    expect(sessionsInput.value).toBe('3');
    expect(component.programEstimate()?.sessions).toBe(72);
    monthsInput.value = '13';
    monthsInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(component.programEstimate()).toBeNull();
    component.goToSchedule();
    expect(component.currentStep()).toBe('service');
    monthsInput.value = '3';
    monthsInput.dispatchEvent(new Event('input'));
    sessionsInput.value = '2';
    sessionsInput.dispatchEvent(new Event('input'));
    component.programStartControl.setValue('2027-01-01');
    component.dateControl.setValue('2027-01-01');
    component.timeControl.setValue('09:00 - 10:00');
    fixture.detectChanges();
    expect(monthsSlider.value).toBe('3');
    expect(sessionsSlider.value).toBe('2');
    expect(fixture.nativeElement.textContent).toContain('10.800,00');
    component.goToSchedule();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[aria-current="step"]').textContent).toContain('Dato og tid');
    expect(fixture.nativeElement.querySelector('.selected-summary').textContent).toContain('Træning');
    expect(fixture.nativeElement.textContent).toContain('Forløbet og aftalen oprettes som kladder');
    component.onSubmit(new Event('submit') as SubmitEvent);
    await vi.waitFor(() => expect(newBooking).toHaveBeenCalledOnce());
    expect(newBooking).toHaveBeenCalledWith(expect.objectContaining({
      serviceId: 'training',
      bookingKind: 'program',
      date: '2027-01-01',
      programStartDate: '2027-01-01',
      programSelection: { months: 3, sessionsPerWeek: 2 },
      expectedPriceOre: 1080000,
    }));
    fixture.destroy();
    vi.restoreAllMocks();
  });

  it('books a single hour without creating program preferences', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const newBooking = vi.fn().mockResolvedValue({
      id: 'single-booking', uid: profile.uid, date: '2027-01-05', timePeriod: availability.timePeriods[0],
    });
    await TestBed.configureTestingModule({
      imports: [BookingComponent],
      providers: [
        provideRouter([]),
        { provide: AuthFunctionsService, useValue: { currentUserProfile: signal(profile) } },
        { provide: BookingFunctionsService, useValue: {
          getBookingAvailability: vi.fn().mockResolvedValue(availability),
          getBookedSlots: vi.fn().mockResolvedValue([]),
          reserveBookingSlot: vi.fn().mockResolvedValue({ id: 'reservation-single' }),
          newBooking,
        } },
        { provide: BookingFacade, useValue: { newBooking: vi.fn() } },
        { provide: ServicesFacade, useValue: {
          getServices: () => of([]), isLoadingServices: () => of(false), getLoadingServicesError: () => of(''),
        } },
        { provide: ToastService, useValue: { open: vi.fn() } },
      ],
    }).compileComponents();
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(BookingComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    await vi.waitFor(() => expect(component.scheduleLoading()).toBe(false));
    component.onServiceSelected({
      id: 'training', title: 'Træning', time: '60 min.', price: '500 kr.', description: '', image: '',
    });
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('input[value="single"]') as HTMLInputElement).click();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('En enkelttime koster 500 kr.');
    expect(fixture.nativeElement.querySelector('#program-start')).toBeNull();
    component.goToSchedule();
    component.dateControl.setValue('2027-01-05');
    component.timeControl.setValue('09:00 - 10:00');
    fixture.detectChanges();
    component.onSubmit(new Event('submit') as SubmitEvent);
    await vi.waitFor(() => expect(newBooking).toHaveBeenCalledOnce());
    const request = newBooking.mock.calls[0][0];
    expect(request.bookingKind).toBe('single');
    expect(request.expectedPriceOre).toBe(50000);
    expect(request.programSelection).toBeUndefined();
    expect(request.programStartDate).toBeUndefined();
    fixture.destroy();
    vi.restoreAllMocks();
  });

  it.each(['confirmed', 'awaiting_guardian', 'missing'] as const)(
    'avoids a second booking when release fails and booking status is %s',
    async (status) => {
      vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const saved = {
        id: 'booking-4', uid: profile.uid, date: '2027-01-05',
        timePeriod: availability.timePeriods[0], reservationId: 'reservation-4', status,
        ...(status === 'awaiting_guardian' ? { testGuardianPending: true } : {}),
      };
      const newBooking = vi.fn().mockRejectedValue(new Error('Network failed'));
      const toast = { open: vi.fn() };
      const bookingFacade = { newBooking: vi.fn() };
      const getBookings = status !== 'missing'
        ? vi.fn().mockResolvedValue([saved])
        : vi.fn().mockRejectedValue(new Error('Offline'));
      await TestBed.configureTestingModule({
        imports: [BookingComponent],
        providers: [
          provideRouter([]),
          { provide: AuthFunctionsService, useValue: { currentUserProfile: signal(profile) } },
          {
            provide: BookingFunctionsService,
            useValue: {
              getBookingAvailability: vi.fn().mockResolvedValue(availability),
              getBookedSlots: vi.fn().mockResolvedValue([]),
              getBookings,
              reserveBookingSlot: vi.fn().mockResolvedValue({ id: 'reservation-4' }),
              releaseBookingReservation: vi.fn().mockRejectedValue(new Error('Release failed')),
              newBooking,
            },
          },
          { provide: BookingFacade, useValue: bookingFacade },
          {
            provide: ServicesFacade,
            useValue: {
              getServices: () => of([]),
              isLoadingServices: () => of(false),
              getLoadingServicesError: () => of(''),
            },
          },
          { provide: ToastService, useValue: toast },
        ],
      }).compileComponents();
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      const fixture = TestBed.createComponent(BookingComponent);
      fixture.detectChanges();
      const component = fixture.componentInstance;
      await vi.waitFor(() => expect(component.scheduleLoading()).toBe(false));
      component.serviceControl.setValue('Training');
      component.dateControl.setValue('2027-01-05');
      component.timeControl.setValue('09:00 - 10:00');
      component.goToSchedule();
      component.onSubmit(new Event('submit') as SubmitEvent);
      await vi.waitFor(() => expect(component.isBooking()).toBe(false));
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('form')).toBeNull();
      if (status !== 'missing') {
        expect(bookingFacade.newBooking).toHaveBeenCalledWith(
          expect.objectContaining({ id: saved.id }),
        );
        expect(navigate).toHaveBeenCalledWith(['/booking/confirmation', saved.id]);
        if (status === 'awaiting_guardian') {
          expect(fixture.nativeElement.textContent).toContain('Din booking afventer værge');
          expect(fixture.nativeElement.textContent).not.toContain('Din booking er bekræftet');
        }
      } else {
        expect(component.bookingOutcomeUnknown()).toBe(true);
        expect(fixture.nativeElement.textContent).toContain('Bookingens status er ukendt');
        expect(navigate).not.toHaveBeenCalled();
      }
      component.onSubmit(new Event('submit') as SubmitEvent);
      expect(newBooking).toHaveBeenCalledOnce();
      fixture.destroy();
      vi.restoreAllMocks();
    },
  );
});
