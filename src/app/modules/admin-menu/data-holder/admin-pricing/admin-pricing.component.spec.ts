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

  it('displays pending programs and saved quotes in separate overview panels', async () => {
    const program = {
      id: 'program', customerId: profile.uid, serviceName: 'Personlig træning',
      firstBookingId: 'booking', priceSnapshot: quote, linkedBookingStatus: 'confirmed',
    };
    await TestBed.configureTestingModule({
      imports: [AdminPricingComponent],
      providers: [{
        provide: AdminFunctionsService,
        useValue: {
          getPriceQuotes: vi.fn().mockResolvedValue([quote]),
          getPendingPrograms: vi.fn().mockResolvedValue([program]),
        },
      }, { provide: BookingFacade, useValue: { updateBooking: vi.fn() } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(AdminPricingComponent);
    fixture.componentRef.setInput('profiles', [profile]);
    fixture.componentRef.setInput('bookings', []);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    const grid = fixture.nativeElement.querySelector('.overview-grid') as HTMLElement;
    const programs = grid.querySelector('[aria-labelledby="programs-heading"]') as HTMLElement;
    const quotes = grid.querySelector('[aria-labelledby="quotes-heading"]') as HTMLElement;
    expect(programs.textContent).toContain('Personlig træning');
    expect(programs.textContent).toContain('1 forløb');
    expect(quotes.textContent).toContain('Test Kunde');
    expect(quotes.textContent).toContain('1 kladde');
    expect(programs.querySelector('#program-sort')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.advanced-settings')).toBeNull();
    fixture.destroy();
  });

  it('sorts the program overview by booking date, start, end and customer', async () => {
    const programs = [
      {
        id: 'later', customerId: profile.uid, serviceName: 'Senere', firstBookingDate: '2030-03-05',
        contractDraft: { startDate: '2030-03-01', endDate: '2030-05-31' }, priceSnapshot: quote,
      },
      {
        id: 'earlier', customerId: 'other', serviceName: 'Tidligere', firstBookingDate: '2030-02-05',
        contractDraft: { startDate: '2030-01-01', endDate: '2030-06-30' }, priceSnapshot: quote,
      },
    ];
    await TestBed.configureTestingModule({
      imports: [AdminPricingComponent],
      providers: [{
        provide: AdminFunctionsService,
        useValue: { getPriceQuotes: vi.fn().mockResolvedValue([]), getPendingPrograms: vi.fn().mockResolvedValue(programs) },
      }, { provide: BookingFacade, useValue: { updateBooking: vi.fn() } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(AdminPricingComponent);
    fixture.componentRef.setInput('profiles', [profile, { ...profile, uid: 'other', firstName: 'Anna' }]);
    fixture.componentRef.setInput('bookings', []);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    const titles = () => [...fixture.nativeElement.querySelectorAll('article.quote h4')]
      .map((heading: Element) => heading.textContent);
    fixture.detectChanges();
    expect(titles()[0]).toContain('Tidligere');
    fixture.componentInstance.sortControl.setValue('end');
    fixture.detectChanges();
    expect(titles()[0]).toContain('Senere');
    fixture.componentInstance.sortControl.setValue('start');
    fixture.detectChanges();
    expect(titles()[0]).toContain('Tidligere');
    fixture.componentInstance.sortControl.setValue('customer');
    fixture.detectChanges();
    expect(titles()[0]).toContain('Anna');
    fixture.destroy();
  });

  it('revises price and dates and requires separate approval of the refreshed contract', async () => {
    const program = {
      id: 'program', customerId: profile.uid, serviceId: 'service', serviceName: 'Træning',
      firstBookingId: 'booking', firstBookingDate: '2030-01-15', quoteId: quote.id,
      status: 'pending', priceStatus: 'proposed', linkedBookingStatus: 'confirmed',
      contractId: 'old', approvedContractId: 'old',
      contractDraft: { startDate: '2030-01-01', endDate: '2030-03-31' }, priceSnapshot: quote,
    };
    const revised = { ...program, contractId: 'new', approvedContractId: '' };
    const getPendingPrograms = vi.fn().mockResolvedValueOnce([program]).mockResolvedValue([revised]);
    const reviseProgramDraft = vi.fn().mockResolvedValue({ id: 'program', contractId: 'new' });
    const approveProgramDraft = vi.fn().mockResolvedValue(undefined);
    await TestBed.configureTestingModule({
      imports: [AdminPricingComponent],
      providers: [{
        provide: AdminFunctionsService,
        useValue: { getPriceQuotes: vi.fn().mockResolvedValue([]), getPendingPrograms, reviseProgramDraft, approveProgramDraft },
      }, { provide: BookingFacade, useValue: { updateBooking: vi.fn() } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(AdminPricingComponent);
    fixture.componentRef.setInput('profiles', [profile]);
    fixture.componentRef.setInput('bookings', []);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    const card = fixture.nativeElement.querySelector('article.quote') as HTMLElement;
    const edit = [...card.querySelectorAll('button')].find((button) => button.textContent?.includes('Redigér'));
    edit?.click();
    fixture.detectChanges();
    fixture.componentInstance.editMonths.setValue(2);
    fixture.componentInstance.editSessions.setValue(1);
    fixture.componentInstance.editDiscount.setValue(15);
    const form = fixture.nativeElement.querySelector('[formcontrolname="discount"]').closest('form') as HTMLFormElement;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(reviseProgramDraft).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(getPendingPrograms).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(fixture.componentInstance.saving()).toBe(false));
    fixture.detectChanges();
    expect(reviseProgramDraft).toHaveBeenCalledWith({
      trainingProgramId: 'program', contractId: 'old', startDate: '2030-01-01',
      months: 2, sessionsPerWeek: 1, discountBasisPoints: 1500,
    });
    const approve = [...fixture.nativeElement.querySelectorAll('article.quote button') as NodeListOf<HTMLButtonElement>]
      .find((button) => button.textContent?.includes('Godkend kladde'));
    expect(approve?.disabled).toBe(false);
    approve?.click();
    await vi.waitFor(() => expect(approveProgramDraft).toHaveBeenCalledWith('program', 'new'));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Kladden er godkendt');
    fixture.destroy();
  });

  it('warns the trainer about declined test health consent without activating the program', async () => {
    const program = {
      id: 'program', customerId: profile.uid, serviceId: 'service', serviceName: 'Træning',
      firstBookingId: 'booking', quoteId: quote.id, status: 'pending', priceStatus: 'proposed',
      linkedBookingStatus: 'confirmed', contractId: 'contract', testContractStatus: 'test_signed',
      testHealthConsentStatus: 'test_declined', priceSnapshot: { ...quote, lengthDiscountOre: 120000 },
    };
    await TestBed.configureTestingModule({
      imports: [AdminPricingComponent],
      providers: [{
        provide: AdminFunctionsService,
        useValue: { getPriceQuotes: vi.fn().mockResolvedValue([]), getPendingPrograms: vi.fn().mockResolvedValue([program]) },
      }, { provide: BookingFacade, useValue: { updateBooking: vi.fn() } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(AdminPricingComponent);
    fixture.componentRef.setInput('profiles', [profile]);
    fixture.componentRef.setInput('bookings', []);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('vurder særskilt');
    expect(fixture.nativeElement.textContent).toContain('Forløbet er ikke aktiveret');
    fixture.destroy();
  });

  it('requires an explicit test outcome and refreshes the recorded assessment', async () => {
    const program = {
      id: 'program', customerId: profile.uid, serviceId: 'service', serviceName: 'Træning',
      firstBookingId: 'booking', quoteId: quote.id, status: 'pending', priceStatus: 'proposed',
      linkedBookingStatus: 'confirmed', contractId: 'contract', testContractStatus: 'test_signed',
      testHealthConsentStatus: 'test_declined', testHealthConsentRevision: '123:456',
      priceSnapshot: { ...quote, lengthDiscountOre: 120000 },
    };
    const assessTestHealthConsent = vi.fn().mockResolvedValue({
      outcome: 'cannot_proceed', assessedAt: '2030-01-01T00:00:00.000Z',
    });
    const getPendingPrograms = vi.fn().mockResolvedValueOnce([program]).mockResolvedValueOnce([program]).mockResolvedValue([{
      ...program, testHealthConsentRevision: '123:457',
      testHealthConsentAssessment: { outcome: 'cannot_proceed', assessedAt: '2030-01-01T00:00:00.000Z' },
    }]);
    await TestBed.configureTestingModule({
      imports: [AdminPricingComponent],
      providers: [{
        provide: AdminFunctionsService,
        useValue: { getPriceQuotes: vi.fn().mockResolvedValue([]), getPendingPrograms, assessTestHealthConsent },
      }, { provide: BookingFacade, useValue: { updateBooking: vi.fn() } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(AdminPricingComponent);
    fixture.componentRef.setInput('profiles', [profile]);
    fixture.componentRef.setInput('bookings', []);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    const fieldset = fixture.nativeElement.querySelector('fieldset') as HTMLFieldSetElement;
    const inputs = fieldset.querySelectorAll('input[type="radio"]') as NodeListOf<HTMLInputElement>;
    const button = fieldset.querySelector('button') as HTMLButtonElement;
    expect([...inputs].every((input) => !input.checked)).toBe(true);
    expect(button.disabled).toBe(true);
    inputs[1].click();
    fixture.detectChanges();
    expect(button.disabled).toBe(false);
    await fixture.componentInstance.load();
    fixture.detectChanges();
    expect(button.disabled).toBe(true);
    inputs[1].click();
    fixture.detectChanges();
    button.click();
    await vi.waitFor(() => expect(getPendingPrograms).toHaveBeenCalledTimes(3));
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    expect(assessTestHealthConsent).toHaveBeenCalledWith('program', '123:456', 'cannot_proceed');
    expect(fixture.nativeElement.textContent).toContain('Seneste testvurdering: Kan ikke gennemføres');
    expect(fixture.nativeElement.textContent).toContain('Forløbet er stadig afventende');
    fixture.destroy();
  });

  it('displays a loading error and allows retrying', async () => {
    const getPriceQuotes = vi.fn().mockRejectedValueOnce(new Error('Hentning fejlede')).mockResolvedValue([]);
    await TestBed.configureTestingModule({
      imports: [AdminPricingComponent],
      providers: [{
        provide: AdminFunctionsService,
        useValue: { getPriceQuotes, getPendingPrograms: vi.fn().mockResolvedValue([]) },
      }, { provide: BookingFacade, useValue: { updateBooking: vi.fn() } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(AdminPricingComponent);
    fixture.componentRef.setInput('profiles', [profile]);
    fixture.componentRef.setInput('bookings', []);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain('Hentning fejlede');
    const retry = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find((button) => button.textContent?.includes('Prøv at hente igen'));
    expect(retry).toBeDefined();
    retry?.click();
    await vi.waitFor(() => expect(fixture.componentInstance.loaded()).toBe(true));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeNull();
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

  it('displays the customer and guardian test choices', async () => {
    const program = {
      id: 'program', customerId: profile.uid, serviceId: 'service', serviceName: 'Træning',
      firstBookingId: 'booking', quoteId: quote.id, status: 'pending', priceStatus: 'proposed',
      linkedBookingStatus: 'confirmed', priceSnapshot: { ...quote, lengthDiscountOre: 120000 }, contractId: 'old',
      contractDraft: { startDate: '2030-01-01', endDate: '2030-03-31' },
      testContractStatus: 'test_guardian_signed',
      testMinorHealthChoices: { customer: 'test_revoked', guardian: 'test_granted' },
    };
    await TestBed.configureTestingModule({
      imports: [AdminPricingComponent],
      providers: [{
        provide: AdminFunctionsService,
        useValue: {
          getPriceQuotes: vi.fn().mockResolvedValue([]),
          getPendingPrograms: vi.fn().mockResolvedValue([program]),
        },
      }, { provide: BookingFacade, useValue: { updateBooking: vi.fn() } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(AdminPricingComponent);
    fixture.componentRef.setInput('profiles', [profile]);
    fixture.componentRef.setInput('bookings', []);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loaded()).toBe(true));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Kundens valg: tilbagekaldt (test)');
    expect(fixture.nativeElement.textContent).toContain('Værgens valg: ja (test)');
    expect(fixture.nativeElement.textContent).toContain('ikke vurderet juridisk gyldighed');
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
    await TestBed.configureTestingModule({
      imports: [AdminPricingComponent],
      providers: [{
        provide: AdminFunctionsService,
        useValue: { getPriceQuotes: vi.fn().mockResolvedValue([]), getPendingPrograms },
      }, { provide: BookingFacade, useValue: { updateBooking: vi.fn() } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(AdminPricingComponent);
    fixture.componentRef.setInput('profiles', [profile]);
    fixture.componentRef.setInput('bookings', []);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loaded()).toBe(true));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Første booking: Aflyst');
    const refresh = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find((button) => button.textContent?.includes('Opdatér forløb'));
    refresh?.click();
    await vi.waitFor(() => expect(getPendingPrograms).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Første booking: Bekræftet');
    fixture.destroy();
  });

  it('blocks editing and approval while a linked booking change awaits review', async () => {
    const program = {
      id: 'program', customerId: profile.uid, serviceId: 'service', serviceName: 'Træning',
      firstBookingId: 'booking', quoteId: quote.id, status: 'pending', priceStatus: 'proposed',
      linkedBookingStatus: 'confirmed', bookingReviewRequired: true,
      bookingReview: { reason: 'first_booking_rescheduled', bookingId: 'booking', at: '2030-01-02T00:00:00.000Z' },
      priceSnapshot: { ...quote, lengthDiscountOre: 120000 }, contractId: 'contract',
      contractDraft: { startDate: '2030-01-01', endDate: '2030-03-31' },
    };
    await TestBed.configureTestingModule({
      imports: [AdminPricingComponent],
      providers: [{
        provide: AdminFunctionsService,
        useValue: {
          getPriceQuotes: vi.fn().mockResolvedValue([]),
          getPendingPrograms: vi.fn().mockResolvedValue([program]),
        },
      }, { provide: BookingFacade, useValue: { updateBooking: vi.fn() } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(AdminPricingComponent);
    fixture.componentRef.setInput('profiles', [profile]);
    fixture.componentRef.setInput('bookings', []);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loaded()).toBe(true));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('kræver administrativ gennemgang');
    const buttons = [...fixture.nativeElement.querySelectorAll('article.quote button') as NodeListOf<HTMLButtonElement>];
    expect(buttons.find((button) => button.textContent?.includes('Redigér'))?.disabled).toBe(true);
    expect(buttons.find((button) => button.textContent?.includes('Godkend kladde'))?.disabled).toBe(true);
    fixture.destroy();
  });

  it('records an admin review note and clears the review block', async () => {
    const note = 'Kontrolleret ombookingen';
    const program = {
      id: 'program', customerId: profile.uid, serviceId: 'service', serviceName: 'Træning',
      firstBookingId: 'booking', quoteId: quote.id, status: 'pending', priceStatus: 'proposed',
      linkedBookingStatus: 'confirmed', bookingReviewRequired: true,
      bookingReview: { reason: 'first_booking_rescheduled', bookingId: 'booking', at: '2030-01-02T00:00:00.000Z' },
      priceSnapshot: { ...quote, lengthDiscountOre: 120000 },
    };
    const reviewPendingProgramBooking = vi.fn().mockResolvedValue({
      id: 'program',
      bookingReviewRequired: false,
      bookingReview: { ...program.bookingReview, reviewedAt: '2030-01-03T00:00:00.000Z', reviewNote: note },
    });
    const prompt = vi.spyOn(window, 'prompt').mockReturnValue(note);
    await TestBed.configureTestingModule({
      imports: [AdminPricingComponent],
      providers: [{
        provide: AdminFunctionsService,
        useValue: {
          getPriceQuotes: vi.fn().mockResolvedValue([]),
          getPendingPrograms: vi.fn().mockResolvedValue([program]),
          reviewPendingProgramBooking,
        },
      }, { provide: BookingFacade, useValue: { updateBooking: vi.fn() } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(AdminPricingComponent);
    fixture.componentRef.setInput('profiles', [profile]);
    fixture.componentRef.setInput('bookings', []);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loaded()).toBe(true));
    const pendingProgram = fixture.componentInstance.programs()[0];
    await fixture.componentInstance.reviewBookingChange(pendingProgram);
    fixture.detectChanges();

    expect(reviewPendingProgramBooking).toHaveBeenCalledWith('program', note);
    expect(fixture.componentInstance.programs()[0].bookingReviewRequired).toBe(false);
    expect(fixture.nativeElement.textContent).toContain('Bookingændringen er gennemgået');
    expect(fixture.nativeElement.textContent).toContain(note);
    prompt.mockRestore();
    fixture.destroy();
  });

  it('links a replacement booking and refreshes the new contract draft', async () => {
    const program = {
      id: 'program', customerId: profile.uid, serviceId: 'service', serviceName: 'Træning',
      firstBookingId: 'cancelled-booking', quoteId: quote.id, status: 'pending', priceStatus: 'proposed',
      linkedBookingStatus: 'cancelled', bookingReviewRequired: true,
      bookingReview: { reason: 'first_booking_cancelled', bookingId: 'cancelled-booking', at: '2030-01-02T00:00:00.000Z' },
      priceSnapshot: { ...quote, lengthDiscountOre: 120000 }, contractId: 'old-contract',
      contractDraft: { startDate: '2030-01-01', endDate: '2030-03-31' },
    };
    const booking = {
      id: 'replacement-booking', uid: profile.uid, date: '2030-02-01',
      timePeriod: { start: { hour: '09', minute: '00' }, end: { hour: '10', minute: '00' } },
      service: 'Træning', serviceId: 'service', status: 'confirmed',
      programSelection: { months: 3, sessionsPerWeek: 2 },
    } as Booking;
    const replaceCancelledProgramBooking = vi.fn().mockResolvedValue({
      id: 'program', firstBookingId: booking.id, bookingReviewRequired: true,
      bookingReview: {
        reason: 'first_booking_replaced', bookingId: booking.id, replacedBookingId: 'cancelled-booking',
        replacementBookingId: booking.id, at: '2030-02-01T00:00:00.000Z',
      },
      supersededContractId: 'old-contract',
      contractId: 'new-contract',
    });
    const updateBooking = vi.fn();
    await TestBed.configureTestingModule({
      imports: [AdminPricingComponent],
      providers: [{
        provide: AdminFunctionsService,
        useValue: {
          getPriceQuotes: vi.fn().mockResolvedValue([]),
          getPendingPrograms: vi.fn().mockResolvedValueOnce([program]).mockResolvedValue([{
            ...program, firstBookingId: booking.id, linkedBookingStatus: 'confirmed',
            contractId: 'new-contract', contractPreview: 'Ny aftale',
          }]),
          replaceCancelledProgramBooking,
        },
      }, { provide: BookingFacade, useValue: { updateBooking } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(AdminPricingComponent);
    fixture.componentRef.setInput('profiles', [profile]);
    fixture.componentRef.setInput('bookings', [booking]);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loaded()).toBe(true));
    fixture.componentInstance.replacementProgramId.setValue(program.id);
    fixture.componentInstance.replacementBookingId.setValue(booking.id);

    await fixture.componentInstance.replaceCancelledBooking();
    fixture.detectChanges();

    expect(replaceCancelledProgramBooking).toHaveBeenCalledWith(program.id, booking.id);
    expect(updateBooking).toHaveBeenCalledWith({ ...booking, trainingProgramId: program.id, contractId: 'new-contract' });
    expect(fixture.componentInstance.programs()[0].firstBookingId).toBe(booking.id);
    expect(fixture.componentInstance.programs()[0].contractId).toBe('new-contract');
    expect(fixture.componentInstance.programs()[0].bookingReviewRequired).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('Den nye booking og kontraktkladde er oprettet');
    expect(fixture.nativeElement.textContent).toContain('Ny aftale');
    fixture.destroy();
  });
});
