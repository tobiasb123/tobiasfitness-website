import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FirebaseService } from '@modules/firebase';
import { vi } from 'vitest';
import { CustomerProgramsComponent } from './customer-programs.component';

describe('CustomerProgramsComponent', () => {
  it('explains when a contract is awaiting trainer approval', async () => {
    const httpGet = vi.fn().mockResolvedValue({
      customerId: 'customer',
      programs: [{
        id: 'program', serviceName: 'Personlig træning', months: 3, sessionsPerWeek: 2,
        sessions: 24, firstBookingId: 'booking', firstBookingStatus: 'confirmed',
        contractId: 'contract', contractApproved: false,
      }],
    });
    await TestBed.configureTestingModule({
      imports: [CustomerProgramsComponent],
      providers: [provideRouter([]), { provide: FirebaseService, useValue: { httpGet } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(CustomerProgramsComponent);
    fixture.componentRef.setInput('customerId', 'customer');
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Afventer trænerens godkendelse');
    fixture.destroy();
  });

  it('displays the independent minor and guardian test choices without an assessment', async () => {
    const httpGet = vi.fn().mockResolvedValue({
      customerId: 'customer',
      programs: [{
        id: 'program', serviceName: 'Personlig træning', months: 3, sessionsPerWeek: 2,
        sessions: 24, firstBookingId: 'booking', firstBookingStatus: 'awaiting_guardian', contractId: 'contract',
        testContractStatus: 'test_guardian_signed',
        testMinorHealthChoices: { customer: 'test_declined', guardian: 'not_decided' },
      }],
    });
    await TestBed.configureTestingModule({
      imports: [CustomerProgramsComponent],
      providers: [provideRouter([]), { provide: FirebaseService, useValue: { httpGet } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(CustomerProgramsComponent);
    fixture.componentRef.setInput('customerId', 'customer');
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Dit testvalg: nej (test)');
    expect(fixture.nativeElement.textContent).toContain('Værgens testvalg: ikke valgt');
    expect(fixture.nativeElement.textContent).not.toContain('særskilt vurdering');
    fixture.destroy();
  });

  it('explains that a test-signed program with revoked consent needs a separate assessment', async () => {
    const httpGet = vi.fn().mockResolvedValue({
      customerId: 'customer',
      programs: [{
        id: 'program', serviceName: 'Personlig træning', months: 3, sessionsPerWeek: 2,
        sessions: 24, firstBookingId: 'booking', firstBookingStatus: 'confirmed', contractId: 'contract',
        testContractStatus: 'test_signed', testHealthConsentStatus: 'test_revoked',
      }],
    });
    await TestBed.configureTestingModule({
      imports: [CustomerProgramsComponent],
      providers: [provideRouter([]), { provide: FirebaseService, useValue: { httpGet } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(CustomerProgramsComponent);
    fixture.componentRef.setInput('customerId', 'customer');
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('særskilt vurdering');
    expect(fixture.nativeElement.textContent).toContain('aktiverer ikke forløbet');
    expect(fixture.nativeElement.textContent).toContain('Se testaftale');
    fixture.destroy();
  });

  it('shows a recorded test assessment without suggesting the program is active', async () => {
    const httpGet = vi.fn().mockResolvedValue({
      customerId: 'customer',
      programs: [{
        id: 'program', serviceName: 'Personlig træning', months: 3, sessionsPerWeek: 2,
        sessions: 24, firstBookingId: 'booking', firstBookingStatus: 'confirmed', contractId: 'contract',
        testContractStatus: 'test_signed', testHealthConsentStatus: 'test_revoked',
        testHealthConsentAssessment: { outcome: 'cannot_proceed', assessedAt: '2030-01-01T00:00:00.000Z' },
      }],
    });
    await TestBed.configureTestingModule({
      imports: [CustomerProgramsComponent],
      providers: [provideRouter([]), { provide: FirebaseService, useValue: { httpGet } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(CustomerProgramsComponent);
    fixture.componentRef.setInput('customerId', 'customer');
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('kan ikke gennemføres');
    expect(fixture.nativeElement.textContent).toContain('Forløbet er ikke aktiveret');
    expect(fixture.nativeElement.textContent).not.toContain('vurdering i testmiljøet afventer');
    fixture.destroy();
  });

  it('shows pending programs and links to the current draft without showing a price', async () => {
    const httpGet = vi.fn().mockResolvedValue({
      customerId: 'customer',
      programs: [{
        id: 'program', serviceName: 'Personlig træning', months: 3, sessionsPerWeek: 2,
        sessions: 24, firstBookingId: 'booking', firstBookingStatus: 'cancelled',
        bookingReviewRequired: true, bookingReviewReason: 'first_booking_cancelled', contractId: 'contract',
      }],
    });
    await TestBed.configureTestingModule({
      imports: [CustomerProgramsComponent],
      providers: [provideRouter([]), { provide: FirebaseService, useValue: { httpGet } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(CustomerProgramsComponent);
    fixture.componentRef.setInput('customerId', 'customer');
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    expect(httpGet).toHaveBeenCalledWith('customerPrograms-getMyPendingPrograms');
    expect(fixture.nativeElement.textContent).toContain('Personlig træning');
    expect(fixture.nativeElement.textContent).toContain('Prisen er ikke accepteret');
    expect(fixture.nativeElement.textContent).toContain('Den første booking er aflyst');
    expect(fixture.nativeElement.textContent).toContain('afventer administrativ gennemgang');
    expect(fixture.nativeElement.textContent).not.toContain('kr.');
    const links = fixture.nativeElement.querySelectorAll('article a') as NodeListOf<HTMLAnchorElement>;
    expect(links[0].getAttribute('href')).toBe('/profile/bookings/booking');
    expect(links[1].getAttribute('href')).toBe('/profile/contracts/contract');
    fixture.destroy();
  });

  it('reports loading errors and permits retrying', async () => {
    const httpGet = vi.fn().mockRejectedValueOnce(new Error('Netværksfejl'))
      .mockResolvedValue({ customerId: 'customer', programs: [] });
    await TestBed.configureTestingModule({
      imports: [CustomerProgramsComponent],
      providers: [provideRouter([]), { provide: FirebaseService, useValue: { httpGet } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(CustomerProgramsComponent);
    fixture.componentRef.setInput('customerId', 'customer');
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain('Netværksfejl');
    fixture.nativeElement.querySelector('button').click();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Du har ingen afventende forløb');
    fixture.destroy();
  });

  it('does not show stale results after switching accounts', async () => {
    let resolveFirst!: (value: unknown) => void;
    const httpGet = vi.fn().mockReturnValueOnce(new Promise((resolve) => { resolveFirst = resolve; }))
      .mockResolvedValueOnce({ customerId: 'second', programs: [] });
    await TestBed.configureTestingModule({
      imports: [CustomerProgramsComponent],
      providers: [provideRouter([]), { provide: FirebaseService, useValue: { httpGet } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(CustomerProgramsComponent);
    fixture.componentRef.setInput('customerId', 'first');
    fixture.detectChanges();
    fixture.componentRef.setInput('customerId', 'second');
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    resolveFirst({
      customerId: 'first', programs: [{
        id: 'old', serviceName: 'Gammelt forløb', months: 1, sessionsPerWeek: 1,
        sessions: 4, firstBookingId: 'old-booking',
      }],
    });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('Gammelt forløb');
    expect(fixture.nativeElement.textContent).toContain('Du har ingen afventende forløb');
    fixture.destroy();
  });

  it('does not show a response belonging to another account', async () => {
    const httpGet = vi.fn().mockResolvedValue({
      customerId: 'other', programs: [{ id: 'other-program', serviceName: 'Andens forløb' }],
    });
    await TestBed.configureTestingModule({
      imports: [CustomerProgramsComponent],
      providers: [provideRouter([]), { provide: FirebaseService, useValue: { httpGet } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(CustomerProgramsComponent);
    fixture.componentRef.setInput('customerId', 'customer');
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain('kunne ikke knyttes til din konto');
    expect(fixture.nativeElement.textContent).not.toContain('Andens forløb');
    fixture.destroy();
  });
});
