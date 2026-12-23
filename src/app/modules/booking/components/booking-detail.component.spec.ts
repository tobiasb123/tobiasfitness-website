import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, UrlSegment } from '@angular/router';
import { BookingFunctionsService } from '@modules/booking';
import { vi } from 'vitest';
import { BookingDetailComponent } from './booking-detail.component';

describe('BookingDetailComponent confirmation', () => {
  const booking = {
    id: 'booking-1',
    uid: 'user-1',
    firstName: 'Test',
    lastName: 'Bruger',
    email: 'test@example.invalid',
    phoneNumber: '12345678',
    service: 'Testforløb',
    date: '2027-01-05',
    timePeriod: { start: { hour: '09', minute: '00' }, end: { hour: '10', minute: '00' } },
    status: 'confirmed' as const,
  };

  it('shows the saved booking and does not invent a payment status', async () => {
    await TestBed.configureTestingModule({
      imports: [BookingDetailComponent],
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              url: [new UrlSegment('booking', {}), new UrlSegment('confirmation', {})],
              paramMap: convertToParamMap({ id: booking.id }),
            },
          },
        },
        { provide: BookingFunctionsService, useValue: { getBookings: vi.fn().mockResolvedValue([booking]) } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(BookingDetailComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    const heading = fixture.nativeElement.querySelector('h1');
    expect(heading.textContent).toContain('Din booking er bekræftet!');
    expect(document.activeElement).toBe(heading);
    expect(fixture.nativeElement.textContent).toContain('Test Bruger');
    expect(fixture.nativeElement.textContent).toContain('Ikke registreret');
    expect(fixture.nativeElement.querySelector('a').getAttribute('href')).toBe('/profile/bookings/booking-1');
    fixture.destroy();
    fixture.nativeElement.remove();
  });

  it('does not claim success when the booking cannot be retrieved', async () => {
    await TestBed.configureTestingModule({
      imports: [BookingDetailComponent],
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              url: [new UrlSegment('confirmation', {})],
              paramMap: convertToParamMap({ id: 'missing' }),
            },
          },
        },
        { provide: BookingFunctionsService, useValue: { getBookings: vi.fn().mockRejectedValue(new Error('Offline')) } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(BookingDetailComponent);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain(
      'Kontrollér din konto',
    );
    expect(fixture.nativeElement.textContent).not.toContain('Din booking er bekræftet!');
    fixture.destroy();
  });
});
