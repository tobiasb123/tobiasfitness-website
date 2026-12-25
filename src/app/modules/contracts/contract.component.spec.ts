import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { AuthFunctionsService } from '@modules/auth';
import { FirebaseService } from '@modules/firebase';
import { vi } from 'vitest';
import { ToastService } from '../core/services/toast/toast.service';
import { ContractComponent } from './contract.component';
import { ContractService } from './services/contract.service';

describe('Guardian contract access', () => {
  async function setup(
    currentUser: { emailVerified: boolean; reload: () => Promise<void> } | null,
    accessError?: Error,
  ) {
    const getGuardianContract = vi.fn().mockResolvedValue({
      invitationId: 'invitation',
      contractId: 'contract',
      guardianName: 'Test Værge',
      guardianEmail: 'guardian@example.invalid',
      contractText: 'Aftalens tekst',
    });
    if (accessError) getGuardianContract.mockRejectedValue(accessError);
    await TestBed.configureTestingModule({
      imports: [ContractComponent],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ token: 'test-token' }) } } },
        { provide: FirebaseService, useValue: { getAuth: () => ({ currentUser, authStateReady: async () => {} }) } },
        { provide: ContractService, useValue: { getGuardianContract } },
        { provide: AuthFunctionsService, useValue: {} },
        { provide: ToastService, useValue: { open: vi.fn() } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(ContractComponent);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.pending()).toBe(false));
    fixture.detectChanges();
    return { fixture, getGuardianContract };
  }

  it('asks signed-out guardians to sign in without requesting the contract', async () => {
    const { fixture, getGuardianContract } = await setup(null);
    expect(getGuardianContract).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('Log ind med værgens inviterede e-mailadresse');
    expect(fixture.nativeElement.textContent).not.toContain('Mine samtykker');
    fixture.destroy();
  });

  it('requires a verified email before requesting the contract', async () => {
    const user = { emailVerified: false, reload: vi.fn().mockResolvedValue(undefined) };
    const { fixture, getGuardianContract } = await setup(user);
    expect(user.reload).toHaveBeenCalledOnce();
    expect(getGuardianContract).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('Bekræft værgens e-mailadresse');
    fixture.destroy();
  });

  it('displays the contract after authenticated access succeeds', async () => {
    const { fixture, getGuardianContract } = await setup({
      emailVerified: true,
      reload: vi.fn().mockResolvedValue(undefined),
    });
    expect(getGuardianContract).toHaveBeenCalledWith('test-token');
    expect(fixture.nativeElement.textContent).toContain('Aftalens tekst');
    expect(fixture.nativeElement.textContent).toContain('Værgeunderskrift er ikke tilgængelig endnu');
    expect(fixture.nativeElement.querySelector('form')).toBeNull();
    fixture.destroy();
  });

  describe('Draft contract', () => {
    it('shows the draft without presenting a signature form', async () => {
      await TestBed.configureTestingModule({
        imports: [ContractComponent],
        providers: [
          provideRouter([]),
          { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}) } } },
          { provide: FirebaseService, useValue: {} },
          {
            provide: ContractService,
            useValue: {
              getMyContracts: vi.fn().mockResolvedValue([{
                id: 'draft', status: 'draft', templateVersion: '1.2', acceptedDocumentText: 'Aftaletekst',
              }]),
              getMyConsents: vi.fn().mockResolvedValue([]),
            },
          },
          { provide: ToastService, useValue: { open: vi.fn() } },
        ],
      }).compileComponents();
      const fixture = TestBed.createComponent(ContractComponent);
      fixture.detectChanges();
      await vi.waitFor(() => expect(fixture.componentInstance.pending()).toBe(false));
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).toContain('Underskrift og nye samtykker er ikke tilgængelige endnu');
      expect(fixture.nativeElement.querySelector('form')).toBeNull();
      fixture.destroy();
    });
  });

  it('displays an access error without showing customer contract controls', async () => {
    const { fixture } = await setup({
      emailVerified: true,
      reload: vi.fn().mockResolvedValue(undefined),
    }, new Error('Log ind med værgens inviterede e-mailadresse'));
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain(
      'Log ind med værgens inviterede e-mailadresse',
    );
    expect(fixture.nativeElement.textContent).not.toContain('Mine samtykker');
    fixture.destroy();
  });
});
