import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FirebaseService } from '@modules/firebase';
import { vi } from 'vitest';
import { CustomerProgramsComponent } from './customer-programs.component';

describe('CustomerProgramsComponent', () => {
  it('shows pending programs and links to the current draft without showing a price', async () => {
    const httpGet = vi.fn().mockResolvedValue({
      customerId: 'customer',
      programs: [{
        id: 'program', serviceName: 'Personlig træning', months: 3, sessionsPerWeek: 2,
        sessions: 24, firstBookingId: 'booking', firstBookingStatus: 'cancelled', contractId: 'contract',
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
