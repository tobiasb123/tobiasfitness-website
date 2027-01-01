import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { AuthFunctionsService } from '@modules/auth';
import { FirebaseService } from '@modules/firebase';
import { vi } from 'vitest';
import { ToastService } from '../core/services/toast/toast.service';
import { ContractComponent } from './contract.component';
import { ContractService, ContractSummary } from './services/contract.service';

describe('Guardian contract access', () => {
  async function setup(
    currentUser: { emailVerified: boolean; reload: () => Promise<void> } | null,
    accessError?: Error,
    testSigningAvailable = false,
  ) {
    const getGuardianContract = vi.fn().mockResolvedValue({
      invitationId: 'invitation',
      contractId: 'contract',
      guardianName: 'Test Værge',
      guardianEmail: 'guardian@example.invalid',
      contractText: 'Aftalens tekst',
      testSigningAvailable,
      relation: 'Forælder',
      payer: 'guardian',
    });
    const signGuardianContract = vi.fn().mockResolvedValue({ status: 'test_signed' });
    if (accessError) getGuardianContract.mockRejectedValue(accessError);
    await TestBed.configureTestingModule({
      imports: [ContractComponent],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ token: 'test-token' }) } } },
        { provide: FirebaseService, useValue: { getAuth: () => ({ currentUser, authStateReady: async () => {} }) } },
        { provide: ContractService, useValue: { getGuardianContract, signGuardianContract } },
        { provide: AuthFunctionsService, useValue: {} },
        { provide: ToastService, useValue: { open: vi.fn() } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(ContractComponent);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.pending()).toBe(false));
    fixture.detectChanges();
    return { fixture, getGuardianContract, signGuardianContract };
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

  it('requires both declarations before the guardian can sign the test draft', async () => {
    const { fixture, signGuardianContract } = await setup({
      emailVerified: true, reload: vi.fn().mockResolvedValue(undefined),
    }, undefined, true);
    expect(fixture.nativeElement.textContent).toContain('ikke juridisk gyldig');
    expect((fixture.nativeElement.querySelector('button[type="submit"]') as HTMLButtonElement).disabled).toBe(true);
    await fixture.componentInstance.signAsGuardian();
    expect(signGuardianContract).not.toHaveBeenCalled();
    fixture.componentInstance.guardianSigningForm.setValue({
      fullName: 'Test Værge', accepted: true, hasAuthority: true,
    });
    await fixture.componentInstance.signAsGuardian();
    expect(signGuardianContract).toHaveBeenCalledWith({
      invitationId: 'invitation', token: 'test-token', fullName: 'Test Værge',
      accepted: true, hasAuthority: true,
    });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('fortsat afventende');
    fixture.destroy();
  });

  describe('Draft contract', () => {
    it('requires an explicit minor test choice and only permits revoking the customer choice', async () => {
      const contract: ContractSummary = {
        id: 'minor-contract', status: 'test_guardian_signed', templateVersion: '1.2', testOnly: true,
        customerId: 'customer', acceptedDocumentText: 'Aftaletekst', sha256: 'hash',
        createdAt: '2030-01-01', updatedAt: '2030-01-01', guardianTestAvailable: true,
      };
      const recordMinorTestHealthChoice = vi.fn().mockResolvedValue({ status: 'test_granted' });
      await TestBed.configureTestingModule({
        imports: [ContractComponent],
        providers: [
          provideRouter([]),
          { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}) } } },
          { provide: FirebaseService, useValue: {} },
          { provide: ContractService, useValue: {
            getMyContracts: vi.fn().mockResolvedValue([contract]),
            getMyConsents: vi.fn().mockResolvedValue([
              { id: 'own', contractId: contract.id, type: 'health', status: 'test_granted', testMinorRole: 'customer' },
              { id: 'guardian', contractId: contract.id, type: 'health', status: 'test_granted', testMinorRole: 'guardian' },
            ]),
            recordMinorTestHealthChoice,
          } },
          { provide: ToastService, useValue: { open: vi.fn() } },
        ],
      }).compileComponents();
      const fixture = TestBed.createComponent(ContractComponent);
      fixture.detectChanges();
      await vi.waitFor(() => expect(fixture.componentInstance.pending()).toBe(false));
      fixture.detectChanges();
      const radios = fixture.nativeElement.querySelectorAll('input[type="radio"]') as NodeListOf<HTMLInputElement>;
      expect([...radios].every((radio) => !radio.checked)).toBe(true);
      expect((fixture.nativeElement.querySelector('button[type="submit"]') as HTMLButtonElement).disabled).toBe(true);
      expect(fixture.nativeElement.textContent).not.toContain('særskilt vurdering');
      expect(fixture.nativeElement.textContent).toContain('Dit testvalg: ja (test)');
      expect(fixture.nativeElement.textContent).toContain('Værgens testvalg: ja (test)');
      expect(fixture.nativeElement.textContent).toContain('Værgens testunderskrift er gemt');
      expect(fixture.nativeElement.textContent).not.toContain('test_guardian_signed');
      expect(fixture.nativeElement.textContent).not.toContain('test_granted');
      expect(fixture.nativeElement.querySelectorAll('.consents-card button')).toHaveLength(1);
      radios[1].click();
      fixture.detectChanges();
      await fixture.componentInstance.saveMinorTestChoice(contract);
      expect(recordMinorTestHealthChoice).toHaveBeenCalledWith(contract.id, 'customer', 'declined');
      await fixture.componentInstance.revokeMinorTestChoice({
        id: 'guardian', contractId: contract.id, type: 'health', status: 'test_granted', testMinorRole: 'guardian', details: {},
      });
      expect(recordMinorTestHealthChoice).toHaveBeenCalledTimes(1);
      await fixture.componentInstance.revokeMinorTestChoice({
        id: 'own', contractId: contract.id, type: 'health', status: 'test_granted', testMinorRole: 'customer', details: {},
      });
      expect(recordMinorTestHealthChoice).toHaveBeenLastCalledWith(contract.id, 'customer', 'revoked');
      fixture.destroy();
    });

    it.each(['test_guardian_signed', 'superseded'] as const)(
      'retries the guardian PDF archive for %s and shows its download when complete', async (status) => {
      const contract: ContractSummary = {
        id: 'guardian-contract', status, templateVersion: '1.2', testOnly: true,
        customerId: 'customer', acceptedDocumentText: 'Aftaletekst', sha256: 'hash',
        createdAt: '2030-01-01', updatedAt: '2030-01-01', guardianTestAvailable: true,
        guardianTestArchiveAvailable: status === 'superseded',
      };
      const getMyContracts = vi.fn().mockResolvedValueOnce([contract]).mockResolvedValue([{
        ...contract, guardianTestArchiveAvailable: false, pdfSha256: 'pdf-hash', pdfStoragePath: 'contracts-test/file',
      }]);
      const archiveGuardianTestContract = vi.fn().mockResolvedValue({ status: 'test_signed', pdfSha256: 'pdf-hash' });
      await TestBed.configureTestingModule({
        imports: [ContractComponent],
        providers: [
          provideRouter([]),
          { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}) } } },
          { provide: FirebaseService, useValue: {} },
          { provide: ContractService, useValue: {
            getMyContracts, getMyConsents: vi.fn().mockResolvedValue([]), archiveGuardianTestContract,
          } },
          { provide: ToastService, useValue: { open: vi.fn() } },
        ],
      }).compileComponents();
      const fixture = TestBed.createComponent(ContractComponent);
      fixture.detectChanges();
      await vi.waitFor(() => expect(fixture.componentInstance.pending()).toBe(false));
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).toContain(status === 'superseded'
        ? 'Den tidligere værgetestunderskrift mangler et PDF-arkiv' : 'Underskriften gemmes ikke igen');
      await fixture.componentInstance.archiveGuardianTestContract(contract);
      fixture.detectChanges();
      expect(archiveGuardianTestContract).toHaveBeenCalledWith(contract.id);
      expect(fixture.nativeElement.textContent).toContain(status === 'superseded'
        ? 'Download tidligere værge-test-PDF' : 'Download værgens test-PDF');
      fixture.destroy();
    });

    it('sends a test invitation with the guardian and payer information', async () => {
      const contract: ContractSummary = {
        id: 'minor-draft', status: 'draft', templateVersion: '1.2',
        customerId: 'customer', acceptedDocumentText: 'Aftaletekst', sha256: 'hash',
        createdAt: '2030-01-01', updatedAt: '2030-01-01', guardianTestAvailable: true,
      };
      const createGuardianInvitation = vi.fn().mockResolvedValue({ status: 'test_pending' });
      await TestBed.configureTestingModule({
        imports: [ContractComponent],
        providers: [
          provideRouter([]),
          { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}) } } },
          { provide: FirebaseService, useValue: {} },
          { provide: ContractService, useValue: {
            getMyContracts: vi.fn().mockResolvedValue([contract]),
            getMyConsents: vi.fn().mockResolvedValue([]), createGuardianInvitation,
          } },
          { provide: ToastService, useValue: { open: vi.fn() } },
        ],
      }).compileComponents();
      const fixture = TestBed.createComponent(ContractComponent);
      fixture.detectChanges();
      await vi.waitFor(() => expect(fixture.componentInstance.pending()).toBe(false));
      fixture.detectChanges();
      const emailInput = fixture.nativeElement.querySelector('#guardian-email') as HTMLInputElement;
      const hintId = emailInput.getAttribute('aria-describedby');
      expect(fixture.nativeElement.querySelector(`#${hintId}`).textContent).toContain(
        'forskellig fra kundens',
      );
      expect((fixture.nativeElement.querySelector('button[type="submit"]') as HTMLButtonElement).disabled).toBe(true);
      fixture.componentInstance.guardianInvitationForm.setValue({
        guardianName: 'Test Værge', guardianEmail: 'guardian@example.invalid',
        guardianPhone: '12345678', relation: 'Forælder', payer: 'guardian',
      });
      await fixture.componentInstance.inviteGuardian(contract);
      expect(createGuardianInvitation).toHaveBeenCalledWith({
        contractId: contract.id, guardianName: 'Test Værge', guardianEmail: 'guardian@example.invalid',
        guardianPhone: '12345678', relation: 'Forælder', payer: 'guardian',
      });
      fixture.destroy();
    });

    it('shows a contact message when test health consent has been declined', async () => {
      await TestBed.configureTestingModule({
        imports: [ContractComponent],
        providers: [
          provideRouter([]),
          { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}) } } },
          { provide: FirebaseService, useValue: {} },
          {
            provide: ContractService,
            useValue: {
              getMyContracts: vi.fn().mockResolvedValue([]),
              getMyConsents: vi.fn().mockResolvedValue([{
                id: 'consent', type: 'health', status: 'test_declined', details: {},
              }]),
            },
          },
          { provide: ToastService, useValue: { open: vi.fn() } },
        ],
      }).compileComponents();
      const fixture = TestBed.createComponent(ContractComponent);
      fixture.detectChanges();
      await vi.waitFor(() => expect(fixture.componentInstance.pending()).toBe(false));
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).toContain('særskilt vurdering');
      expect(fixture.nativeElement.textContent).toContain('ikke aktiveret');
      fixture.destroy();
    });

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
      expect(fixture.nativeElement.textContent).toContain('Underskrift og nye samtykker er ikke tilgængelige her');
      expect(fixture.nativeElement.textContent).toContain('Udskriv / gem kladde som PDF');
      expect(fixture.nativeElement.querySelector('form')).toBeNull();
      fixture.destroy();
    });

    it('offers an unselected, test-only signature and consent form when enabled by the emulator', async () => {
      const contract: ContractSummary = {
        id: 'test-draft', status: 'draft', templateVersion: '1.2',
        customerId: 'customer', acceptedDocumentText: 'Aftaletekst', sha256: 'test-hash',
        createdAt: '2030-01-01T00:00:00.000Z', updatedAt: '2030-01-01T00:00:00.000Z',
        testSigningAvailable: true,
      };
      const signContract = vi.fn().mockResolvedValue({
        id: contract.id, status: 'test_signed', pdfSha256: 'test-hash',
      });
      await TestBed.configureTestingModule({
        imports: [ContractComponent],
        providers: [
          provideRouter([]),
          { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}) } } },
          { provide: FirebaseService, useValue: {} },
          {
            provide: ContractService,
            useValue: {
              getMyContracts: vi.fn().mockResolvedValue([contract]),
              getMyConsents: vi.fn().mockResolvedValue([]),
              signContract,
            },
          },
          { provide: ToastService, useValue: { open: vi.fn() } },
        ],
      }).compileComponents();
      const fixture = TestBed.createComponent(ContractComponent);
      fixture.detectChanges();
      await vi.waitFor(() => expect(fixture.componentInstance.pending()).toBe(false));
      fixture.detectChanges();

      expect(fixture.nativeElement.textContent).toContain('TESTMILJØ');
      expect(fixture.nativeElement.textContent).toContain('Der anmodes ikke om samtykke til billeder eller videoer');
      expect([...fixture.nativeElement.querySelectorAll('input[type="radio"]')]
        .every((input: HTMLInputElement) => !input.checked)).toBe(true);
      expect((fixture.nativeElement.querySelector('input[type="checkbox"]') as HTMLInputElement).checked).toBe(false);
      expect((fixture.nativeElement.querySelector('button[type="submit"]') as HTMLButtonElement).disabled).toBe(true);

      fixture.componentInstance.testSigningForm.controls.fullName.setValue('Test Kunde');
      fixture.componentInstance.testSigningForm.controls.healthConsent.setValue('declined');
      fixture.componentInstance.testSigningForm.controls.accepted.setValue(true);
      await fixture.componentInstance.signTestContract(contract);

      expect(signContract).toHaveBeenCalledWith(expect.objectContaining({
        contractId: contract.id,
        fullName: 'Test Kunde',
        accepted: true,
        consents: { health: 'declined' },
      }));
      fixture.destroy();
    });

    it('rechecks the draft and prints the current text', async () => {
      const old = { id: 'draft', status: 'draft', templateVersion: '1.2', acceptedDocumentText: 'Tidligere tekst' };
      const current = { ...old, acceptedDocumentText: 'Aktuel tekst ☒ ☐ æøå' };
      const getMyContracts = vi.fn().mockResolvedValueOnce([old]).mockResolvedValueOnce([current]);
      await TestBed.configureTestingModule({
        imports: [ContractComponent],
        providers: [
          provideRouter([]),
          { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}) } } },
          { provide: FirebaseService, useValue: {} },
          { provide: ContractService, useValue: { getMyContracts, getMyConsents: vi.fn().mockResolvedValue([]) } },
          { provide: ToastService, useValue: { open: vi.fn() } },
        ],
      }).compileComponents();
      const fixture = TestBed.createComponent(ContractComponent);
      const frame = document.createElement('iframe');
      document.body.append(frame);
      const printWindow = frame.contentWindow!;
      const open = vi.spyOn(window, 'open').mockReturnValue(printWindow);
      const print = vi.spyOn(printWindow, 'print').mockImplementation(() => {});
      vi.spyOn(printWindow, 'focus').mockImplementation(() => {});
      try {
        fixture.detectChanges();
        await vi.waitFor(() => expect(fixture.componentInstance.pending()).toBe(false));
        fixture.detectChanges();
        const button = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
          .find((item) => item.textContent?.includes('gem kladde som PDF'));
        button?.click();
        await vi.waitFor(() => expect(print).toHaveBeenCalledOnce());
        expect(getMyContracts).toHaveBeenCalledTimes(2);
        expect(printWindow.document.querySelector('pre')?.textContent).toBe(current.acceptedDocumentText);
        expect(printWindow.document.body.textContent).toContain('KLADDE - IKKE UNDERSKREVET');
        printWindow.document.querySelector('button')?.click();
        expect(print).toHaveBeenCalledTimes(2);
      } finally {
        open.mockRestore();
        fixture.destroy();
        frame.remove();
      }
    });

    it('does not print a draft that has since been superseded', async () => {
      const old = { id: 'draft', status: 'draft', templateVersion: '1.2', acceptedDocumentText: 'Tidligere tekst' };
      const getMyContracts = vi.fn().mockResolvedValueOnce([old])
        .mockResolvedValueOnce([{ ...old, status: 'superseded' }]);
      const toast = { open: vi.fn() };
      await TestBed.configureTestingModule({
        imports: [ContractComponent],
        providers: [
          provideRouter([]),
          { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}) } } },
          { provide: FirebaseService, useValue: {} },
          { provide: ContractService, useValue: { getMyContracts, getMyConsents: vi.fn().mockResolvedValue([]) } },
          { provide: ToastService, useValue: toast },
        ],
      }).compileComponents();
      const fixture = TestBed.createComponent(ContractComponent);
      const frame = document.createElement('iframe');
      document.body.append(frame);
      const printWindow = frame.contentWindow!;
      const open = vi.spyOn(window, 'open').mockReturnValue(printWindow);
      const print = vi.spyOn(printWindow, 'print').mockImplementation(() => {});
      const close = vi.spyOn(printWindow, 'close').mockImplementation(() => {});
      try {
        fixture.detectChanges();
        await vi.waitFor(() => expect(fixture.componentInstance.pending()).toBe(false));
        await fixture.componentInstance.printDraft();
        expect(print).not.toHaveBeenCalled();
        expect(close).toHaveBeenCalledOnce();
        expect(toast.open).toHaveBeenCalledWith(expect.stringContaining('Kladden er ændret'), 'error');
        expect(fixture.componentInstance.selectedContract()?.status).toBe('superseded');
      } finally {
        open.mockRestore();
        fixture.destroy();
        frame.remove();
      }
    });

    it('reports blocked pop-ups without fetching or printing a draft', async () => {
      const getMyContracts = vi.fn().mockResolvedValue([{
        id: 'draft', status: 'draft', templateVersion: '1.2', acceptedDocumentText: 'Aftaletekst',
      }]);
      const toast = { open: vi.fn() };
      await TestBed.configureTestingModule({
        imports: [ContractComponent],
        providers: [
          provideRouter([]),
          { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}) } } },
          { provide: FirebaseService, useValue: {} },
          { provide: ContractService, useValue: { getMyContracts, getMyConsents: vi.fn().mockResolvedValue([]) } },
          { provide: ToastService, useValue: toast },
        ],
      }).compileComponents();
      const fixture = TestBed.createComponent(ContractComponent);
      const open = vi.spyOn(window, 'open').mockReturnValue(null);
      try {
        fixture.detectChanges();
        await vi.waitFor(() => expect(fixture.componentInstance.pending()).toBe(false));
        await fixture.componentInstance.printDraft();
        expect(getMyContracts).toHaveBeenCalledOnce();
        expect(toast.open).toHaveBeenCalledWith(expect.stringContaining('Tillad pop op-vinduer'), 'error');
      } finally {
        open.mockRestore();
        fixture.destroy();
      }
    });

    it('lets the customer select a different draft', async () => {
      await TestBed.configureTestingModule({
        imports: [ContractComponent],
        providers: [
          provideRouter([]),
          { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}) } } },
          { provide: FirebaseService, useValue: {} },
          {
            provide: ContractService,
            useValue: {
              getMyContracts: vi.fn().mockResolvedValue([
                { id: 'first', status: 'draft', templateVersion: '1.2', acceptedDocumentText: 'Første aftale' },
                { id: 'second', status: 'draft', templateVersion: '1.2', acceptedDocumentText: 'Anden aftale' },
              ]),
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
      const buttons = fixture.nativeElement.querySelectorAll('li button') as NodeListOf<HTMLButtonElement>;
      expect(buttons[0].getAttribute('aria-pressed')).toBe('true');
      buttons[1].click();
      fixture.detectChanges();
      expect(buttons[1].getAttribute('aria-pressed')).toBe('true');
      expect(fixture.nativeElement.textContent).toContain('Anden aftale');
      fixture.destroy();
    });

    it('prefers the current draft and clearly marks a superseded version', async () => {
      await TestBed.configureTestingModule({
        imports: [ContractComponent],
        providers: [
          provideRouter([]),
          { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}) } } },
          { provide: FirebaseService, useValue: {} },
          {
            provide: ContractService,
            useValue: {
              getMyContracts: vi.fn().mockResolvedValue([
                { id: 'old', status: 'superseded', templateVersion: '1.2', acceptedDocumentText: 'Gammel' },
                { id: 'new', status: 'draft', templateVersion: '1.2', acceptedDocumentText: 'Ny' },
              ]),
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
      expect(fixture.componentInstance.selectedContract()?.id).toBe('new');
      const buttons = fixture.nativeElement.querySelectorAll('li button') as NodeListOf<HTMLButtonElement>;
      buttons[0].click();
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).toContain('Denne tidligere kladde er erstattet');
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
