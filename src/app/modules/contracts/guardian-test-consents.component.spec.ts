import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { vi } from 'vitest';
import { routes } from '../../app.routes';
import { GuardianTestConsentsComponent } from './guardian-test-consents.component';
import { ContractService } from './services/contract.service';

@Component({ template: 'Konto' })
class AccountStubComponent {}

describe('GuardianTestConsentsComponent', () => {
  it('navigates back to the existing account route', async () => {
    expect(routes.some((route) => route.path === 'account-management')).toBe(true);
    await TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'profile/guardian-test-consents', component: GuardianTestConsentsComponent },
          { path: 'account-management', component: AccountStubComponent },
        ]),
        { provide: ContractService, useValue: { getMyGuardianTestHealthChoices: vi.fn().mockResolvedValue([]) } },
      ],
    }).compileComponents();
    const harness = await RouterTestingHarness.create('/profile/guardian-test-consents');
    const link = harness.routeNativeElement!.querySelector<HTMLAnchorElement>('.back-link')!;

    expect(link.getAttribute('href')).toBe('/account-management');
    link.click();
    await vi.waitFor(() => {
      expect(TestBed.inject(Router).url).toBe('/account-management');
      expect(harness.routeNativeElement?.textContent).toContain('Konto');
    });
  });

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
