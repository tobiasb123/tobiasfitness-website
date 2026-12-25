import { TestBed } from '@angular/core/testing';
import { UserProfile } from '@models/auth/interfaces';
import { Booking } from '@models/booking/interfaces';
import { ProgramPriceQuote } from '@models/booking/program-price';
import { BookingFacade } from '@modules/booking';
import { vi } from 'vitest';
import { AdminFunctionsService } from '../../services/admin-functions.service';
import { AdminPricingComponent } from './admin-pricing.component';

describe('AdminPricingComponent', () => {
  const profile: UserProfile = {
    uid: 'customer',
    firstName: 'Test',
    lastName: 'Kunde',
    email: 'kunde@example.invalid',
    age: 30,
    phoneNumber: '',
    address: { street: '', postalCode: 1234, city: '' },
  };
  const quote: ProgramPriceQuote = {
    id: 'quote',
    customerId: profile.uid,
    status: 'draft',
    createdAt: '2026-01-01T00:00:00.000Z',
    createdBy: 'admin',
    months: 3,
    sessionsPerWeek: 2,
    sessions: 24,
    basePriceOre: 1200000,
    lengthDiscountBasisPoints: 1000,
    lengthDiscountOre: 120000,
    discountBasisPoints: 1250,
    discountOre: 135000,
    totalPriceOre: 945000,
    hourlyPriceOre: 39375,
    monthlyPaymentsOre: [315000, 315000, 315000],
  };

  it('saves a discount in basis points and shows the returned draft', async () => {
    const createPriceQuote = vi.fn().mockResolvedValue(quote);
    await TestBed.configureTestingModule({
      imports: [AdminPricingComponent],
      providers: [{
        provide: AdminFunctionsService,
        useValue: { getPriceQuotes: vi.fn().mockResolvedValue([]), getPendingPrograms: vi.fn().mockResolvedValue([]), createPriceQuote },
      }, { provide: BookingFacade, useValue: { updateBooking: vi.fn() } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(AdminPricingComponent);
    fixture.componentRef.setInput('profiles', [profile]);
    fixture.componentRef.setInput('bookings', []);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.componentInstance.customerId.setValue('customer');
    fixture.componentInstance.months.setValue(3);
    fixture.componentInstance.sessionsPerWeek.setValue(2);
    fixture.componentInstance.discount.setValue(12.5);
    fixture.detectChanges();
    const form: HTMLFormElement = fixture.nativeElement.querySelector('form');
    const submitted = form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(submitted).toBe(false);
    expect(createPriceQuote).toHaveBeenCalledWith({
      customerId: 'customer', months: 3, sessionsPerWeek: 2, discountBasisPoints: 1250,
    });
    expect(fixture.nativeElement.textContent).toContain('9.450,00');
    expect(fixture.nativeElement.textContent).toContain('ikke en accepteret aftale');
  });

  it('rejects discounts with more than two decimals', async () => {
    const createPriceQuote = vi.fn();
    await TestBed.configureTestingModule({
      imports: [AdminPricingComponent],
      providers: [{
        provide: AdminFunctionsService,
        useValue: { getPriceQuotes: vi.fn().mockResolvedValue([]), getPendingPrograms: vi.fn().mockResolvedValue([]), createPriceQuote },
      }, { provide: BookingFacade, useValue: { updateBooking: vi.fn() } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(AdminPricingComponent);
    fixture.componentRef.setInput('profiles', [profile]);
    fixture.componentRef.setInput('bookings', []);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.componentInstance.customerId.setValue('customer');
    fixture.componentInstance.discount.setValue(12.345);
    await fixture.componentInstance.create();
    fixture.detectChanges();

    expect(createPriceQuote).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain('højst to decimaler');
  });

  it('disables creation after a loading error and allows retrying', async () => {
    const getPriceQuotes = vi.fn().mockRejectedValueOnce(new Error('Hentning fejlede')).mockResolvedValue([]);
    await TestBed.configureTestingModule({
      imports: [AdminPricingComponent],
      providers: [{
        provide: AdminFunctionsService,
        useValue: { getPriceQuotes, getPendingPrograms: vi.fn().mockResolvedValue([]), createPriceQuote: vi.fn() },
      }, { provide: BookingFacade, useValue: { updateBooking: vi.fn() } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(AdminPricingComponent);
    fixture.componentRef.setInput('profiles', [profile]);
    fixture.componentRef.setInput('bookings', []);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain('Hentning fejlede');
    expect(fixture.nativeElement.querySelector('button[type="submit"]').disabled).toBe(true);
    const retry = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find((button) => button.textContent?.includes('Prøv at hente igen'));
    expect(retry).toBeDefined();
    retry?.click();
    await vi.waitFor(() => expect(fixture.componentInstance.loaded()).toBe(true));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('button[type="submit"]').disabled).toBe(false);
    fixture.destroy();
  });

  it('still displays earlier draft quotes without the new fields', async () => {
    const legacy: ProgramPriceQuote = { ...quote, sessionsPerWeek: undefined, lengthDiscountBasisPoints: undefined,
      lengthDiscountOre: undefined, totalPriceOre: 550000 };
    await TestBed.configureTestingModule({
      imports: [AdminPricingComponent],
      providers: [{
        provide: AdminFunctionsService,
        useValue: { getPriceQuotes: vi.fn().mockResolvedValue([legacy]), getPendingPrograms: vi.fn().mockResolvedValue([]) },
      }, { provide: BookingFacade, useValue: { updateBooking: vi.fn() } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(AdminPricingComponent);
    fixture.componentRef.setInput('profiles', [profile]);
    fixture.componentRef.setInput('bookings', []);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('5.500,00');
    fixture.destroy();
  });

  it('creates a pending program only from a matching quote and booking', async () => {
    const booking: Booking = {
      id: 'booking', uid: profile.uid, firstName: 'Test', lastName: 'Kunde',
      email: profile.email, phoneNumber: '', service: 'Træning', serviceId: 'service',
      status: 'confirmed', date: '2030-01-10',
      timePeriod: { start: { hour: '09', minute: '00' }, end: { hour: '10', minute: '00' } },
      programSelection: { months: 3, sessionsPerWeek: 2 },
    };
    const program = {
      id: 'program', customerId: profile.uid, serviceId: 'service', serviceName: 'Træning',
      firstBookingId: booking.id, quoteId: quote.id, status: 'pending', priceStatus: 'proposed',
      priceSnapshot: { ...quote, lengthDiscountOre: 120000 },
    };
    const createPendingProgram = vi.fn().mockResolvedValue(program);
    const updateBooking = vi.fn();
    await TestBed.configureTestingModule({
      imports: [AdminPricingComponent],
      providers: [{
        provide: AdminFunctionsService,
        useValue: {
          getPriceQuotes: vi.fn().mockResolvedValue([quote]),
          getPendingPrograms: vi.fn().mockResolvedValue([]),
          createPendingProgram,
        },
      }, { provide: BookingFacade, useValue: { updateBooking } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(AdminPricingComponent);
    fixture.componentRef.setInput('profiles', [profile]);
    fixture.componentRef.setInput('bookings', [booking, { ...booking, id: 'other', uid: 'other' }]);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.componentInstance.quoteId.setValue(quote.id);
    fixture.componentInstance.bookingId.setValue(booking.id);
    fixture.detectChanges();
    expect(fixture.componentInstance.matchingBookings().map((item) => item.id)).toEqual(['booking']);
    const forms = fixture.nativeElement.querySelectorAll('form') as NodeListOf<HTMLFormElement>;
    expect(forms[1].dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))).toBe(false);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(createPendingProgram).toHaveBeenCalledWith({ quoteId: quote.id, bookingId: booking.id });
    expect(updateBooking).toHaveBeenCalledWith(expect.objectContaining({ trainingProgramId: 'program' }));
    expect(fixture.nativeElement.textContent).toContain('prisen er ikke accepteret');
    expect(fixture.nativeElement.textContent).toContain('Forløbs-ID: program');
    expect(fixture.componentInstance.matchingBookings()).toEqual([]);
    fixture.destroy();
  });

  it('creates a contract draft for a pending program using the selected dates', async () => {
    const program = {
      id: 'program', customerId: profile.uid, serviceId: 'service', serviceName: 'Træning',
      firstBookingId: 'booking', quoteId: quote.id, status: 'pending', priceStatus: 'proposed',
      linkedBookingStatus: 'confirmed', priceSnapshot: { ...quote, lengthDiscountOre: 120000 },
    };
    const createProgramContractDraft = vi.fn().mockResolvedValue({ id: 'contract' });
    await TestBed.configureTestingModule({
      imports: [AdminPricingComponent],
      providers: [{
        provide: AdminFunctionsService,
        useValue: {
          getPriceQuotes: vi.fn().mockResolvedValue([quote]),
          getPendingPrograms: vi.fn().mockResolvedValue([program]),
          createProgramContractDraft,
        },
      }, { provide: BookingFacade, useValue: { updateBooking: vi.fn() } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(AdminPricingComponent);
    fixture.componentRef.setInput('profiles', [profile]);
    fixture.componentRef.setInput('bookings', []);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loaded()).toBe(true));
    fixture.componentInstance.contractProgramId.setValue('program');
    fixture.componentInstance.contractStart.setValue('2030-01-01');
    fixture.componentInstance.contractEnd.setValue('2030-03-31');
    fixture.detectChanges();
    const forms = fixture.nativeElement.querySelectorAll('form') as NodeListOf<HTMLFormElement>;
    expect(forms[2].dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))).toBe(false);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(createProgramContractDraft).toHaveBeenCalledWith({
      trainingProgramId: 'program', startDate: '2030-01-01', endDate: '2030-03-31',
    });
    expect(fixture.nativeElement.textContent).toContain('Kontraktkladde-ID: contract');
    expect(fixture.nativeElement.textContent).toContain('Den er ikke underskrevet');
    expect(fixture.componentInstance.programs()[0].contractDraft).toEqual({
      startDate: '2030-01-01', endDate: '2030-03-31',
    });
    fixture.destroy();
  });

  it('prefills current dates and sends the expected draft when correcting them', async () => {
    const program = {
      id: 'program', customerId: profile.uid, serviceId: 'service', serviceName: 'Træning',
      firstBookingId: 'booking', quoteId: quote.id, status: 'pending', priceStatus: 'proposed',
      linkedBookingStatus: 'confirmed', priceSnapshot: { ...quote, lengthDiscountOre: 120000 }, contractId: 'old',
      contractDraft: { startDate: '2030-01-01', endDate: '2030-03-31' },
    };
    const createProgramContractDraft = vi.fn().mockResolvedValue({ id: 'new' });
    await TestBed.configureTestingModule({
      imports: [AdminPricingComponent],
      providers: [{
        provide: AdminFunctionsService,
        useValue: {
          getPriceQuotes: vi.fn().mockResolvedValue([]),
          getPendingPrograms: vi.fn().mockResolvedValue([program]),
          createProgramContractDraft,
        },
      }, { provide: BookingFacade, useValue: { updateBooking: vi.fn() } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(AdminPricingComponent);
    fixture.componentRef.setInput('profiles', [profile]);
    fixture.componentRef.setInput('bookings', []);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loaded()).toBe(true));
    fixture.detectChanges();
    const select: HTMLSelectElement = fixture.nativeElement.querySelector('#contract-program');
    select.value = 'program';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.contractStart.value).toBe('2030-01-01');
    expect(fixture.componentInstance.contractEnd.value).toBe('2030-03-31');
    fixture.componentInstance.contractEnd.setValue('2030-04-01');
    const forms = fixture.nativeElement.querySelectorAll('form') as NodeListOf<HTMLFormElement>;
    forms[2].dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(createProgramContractDraft).toHaveBeenCalledWith({
      trainingProgramId: 'program', startDate: '2030-01-01', endDate: '2030-04-01', replacesContractId: 'old',
    });
    expect(fixture.nativeElement.textContent).toContain('Kontraktkladde-ID: new');
    fixture.destroy();
  });

  it('warns about an unconfirmed first booking and refreshes its status', async () => {
    const program = {
      id: 'program', customerId: profile.uid, serviceId: 'service', serviceName: 'Træning',
      firstBookingId: 'booking', quoteId: quote.id, status: 'pending', priceStatus: 'proposed',
      priceSnapshot: { ...quote, lengthDiscountOre: 120000 }, linkedBookingStatus: 'cancelled',
    };
    const getPendingPrograms = vi.fn().mockResolvedValueOnce([program])
      .mockResolvedValue([{ ...program, linkedBookingStatus: 'confirmed' }]);
    const createProgramContractDraft = vi.fn();
    await TestBed.configureTestingModule({
      imports: [AdminPricingComponent],
      providers: [{
        provide: AdminFunctionsService,
        useValue: { getPriceQuotes: vi.fn().mockResolvedValue([]), getPendingPrograms, createProgramContractDraft },
      }, { provide: BookingFacade, useValue: { updateBooking: vi.fn() } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(AdminPricingComponent);
    fixture.componentRef.setInput('profiles', [profile]);
    fixture.componentRef.setInput('bookings', []);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loaded()).toBe(true));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Første booking: Aflyst');
    const select: HTMLSelectElement = fixture.nativeElement.querySelector('#contract-program');
    expect(select.options[1].disabled).toBe(true);
    fixture.componentInstance.contractProgramId.setValue('program');
    fixture.componentInstance.contractStart.setValue('2030-01-01');
    fixture.componentInstance.contractEnd.setValue('2030-03-31');
    await fixture.componentInstance.createContractDraft();
    expect(createProgramContractDraft).not.toHaveBeenCalled();
    const refresh = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find((button) => button.textContent?.includes('Opdatér forløb'));
    refresh?.click();
    await vi.waitFor(() => expect(getPendingPrograms).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Første booking: Bekræftet');
    expect(select.options[1].disabled).toBe(false);
    fixture.destroy();
  });
});
