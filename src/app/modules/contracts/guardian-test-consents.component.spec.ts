import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { GuardianTestConsentsComponent } from './guardian-test-consents.component';
import { ContractService } from './services/contract.service';

describe('GuardianTestConsentsComponent', () => {
  it('requires an explicit choice and allows revocation without changing another agreement', async () => {
    const recordMinorTestHealthChoice = vi.fn().mockResolvedValue({ status: 'test_granted' });
    await TestBed.configureTestingModule({
      imports: [GuardianTestConsentsComponent],
      providers: [provideRouter([]), { provide: ContractService, useValue: {
        getMyGuardianTestHealthChoices: vi.fn().mockResolvedValue([
          { contractId: 'current', contractStatus: 'test_guardian_signed', status: 'not_decided' },
          { contractId: 'old', contractStatus: 'superseded', status: 'test_granted' },
        ]),
        recordMinorTestHealthChoice,
      } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(GuardianTestConsentsComponent);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    const radios = fixture.nativeElement.querySelectorAll('input[type="radio"]') as NodeListOf<HTMLInputElement>;
    expect(radios).toHaveLength(2);
    expect([...radios].every((radio) => !radio.checked)).toBe(true);
    expect((fixture.nativeElement.querySelector('button') as HTMLButtonElement).disabled).toBe(true);
    radios[0].click();
    fixture.detectChanges();
    await fixture.componentInstance.save('current');
    expect(recordMinorTestHealthChoice).toHaveBeenCalledWith('current', 'guardian', 'granted');
    await fixture.componentInstance.revoke('old');
    expect(recordMinorTestHealthChoice).toHaveBeenLastCalledWith('old', 'guardian', 'revoked');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('juridisk gyldighed');
    fixture.destroy();
  });
});
