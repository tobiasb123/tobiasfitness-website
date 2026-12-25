import { TestBed } from '@angular/core/testing';
import { environment } from '@environments';
import { vi } from 'vitest';
import { ToastService } from '../../../core/services/toast/toast.service';
import { AdminFunctionsService } from '../../services/admin-functions.service';
import { AdminFeesComponent } from './admin-fees.component';

describe('AdminFeesComponent', () => {
  const originalEnvironment = environment.type;

  afterEach(() => {
    environment.type = originalEnvironment;
  });

  async function render(type: typeof environment.type) {
    environment.type = type;
    await TestBed.configureTestingModule({
      imports: [AdminFeesComponent],
      providers: [
        { provide: ToastService, useValue: { open: vi.fn() } },
        { provide: AdminFunctionsService, useValue: {
          getFees: vi.fn().mockResolvedValue([{
            id: 'fee', bookingId: 'booking', amountOre: 10000, type: 'cancellation',
            reason: 'Test', status: 'pending',
          }]),
          getPayments: vi.fn().mockResolvedValue([{
            id: 'payment', customerId: 'customer', totalAmountOre: 20000,
            period: '2026-12', status: 'pending',
          }]),
        } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(AdminFeesComponent);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    return fixture;
  }

  it.each(['production', 'development'] as const)('shows existing records without mutation controls in %s', async (type) => {
    const fixture = await render(type);
    const element = fixture.nativeElement as HTMLElement;
    expect(element.textContent).toContain('kun ændres i det lokale testmiljø');
    expect(element.textContent).toContain('100,00');
    expect(element.textContent).toContain('200,00');
    expect(element.querySelectorAll('input, select')).toHaveLength(0);
    expect(Array.from(element.querySelectorAll('button')).map((button) => button.textContent?.trim()))
      .toEqual(['Opdatér']);
    fixture.destroy();
  });

  it('shows clearly labeled test controls in the local emulator configuration', async () => {
    const fixture = await render('developmentFunc');
    const element = fixture.nativeElement as HTMLElement;
    expect(element.textContent).toContain('ikke en forløbsaftale');
    expect(element.textContent?.match(/Øvelsesprogram-ID \(kun test\)/g)).toHaveLength(2);
    expect(element.textContent).toContain('Opret betaling');
    expect(element.textContent).toContain('Markér betalt');
    fixture.destroy();
  });
});
