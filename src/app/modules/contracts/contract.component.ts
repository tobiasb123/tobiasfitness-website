import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { FirebaseService } from '@modules/firebase';
import { testMinorHealthChoiceLabel } from '@models/booking/customer-program';
import { ToastService } from '../core/services/toast/toast.service';
import { ConsentSummary, ContractService, ContractSummary } from './services/contract.service';
import { renderDraftContractPrint } from './draft-contract-print';

@Component({
  selector: 'app-contract',
  imports: [ReactiveFormsModule, RouterModule],
  templateUrl: './contract.component.html',
  styleUrl: './contract.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ContractComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly contracts = inject(ContractService);
  private readonly firebase = inject(FirebaseService);
  private readonly toast = inject(ToastService);

  readonly contractsList = signal<ContractSummary[]>([]);
  readonly consents = signal<ConsentSummary[]>([]);
  readonly selectedContract = signal<ContractSummary | null>(null);
  readonly guardianContract = signal<{
    invitationId: string;
    contractId: string;
    guardianName: string;
    guardianEmail: string;
    contractText: string;
    testSigningAvailable?: boolean;
    relation?: string;
    payer?: 'guardian' | 'customer';
  } | null>(null);
  readonly pending = signal(false);
  readonly guardianMode = signal(false);
  readonly guardianMessage = signal('');
  readonly guardianNeedsSignIn = signal(false);
  readonly guardianSigned = signal(false);
  readonly contractStatusLabel: Record<ContractSummary['status'], string> = {
    draft: 'Kladde',
    test_signing: 'Testunderskrift afventer PDF',
    test_signed: 'Testunderskrevet',
    test_awaiting_guardian: 'Afventer værgens testunderskrift',
    test_guardian_signed: 'Værgens testunderskrift er gemt',
    pending: 'Afventer',
    signed: 'Underskrevet',
    superseded: 'Erstattet',
    cancelled: 'Annulleret',
    awaiting_guardian: 'Afventer værge',
  };
  readonly consentTypeLabel: Record<ConsentSummary['type'], string> = {
    health: 'Helbredsoplysninger',
    image_video: 'Billeder og video',
    guardian: 'Værge',
    start_before_cooling_off: 'Opstart før fortrydelsesfrist',
  };
  readonly consentStatusLabel: Record<ConsentSummary['status'], string> = {
    granted: 'Givet',
    revoked: 'Tilbagekaldt',
    test_granted: 'Ja (test)',
    test_declined: 'Nej (test)',
    test_revoked: 'Tilbagekaldt (test)',
  };
  readonly minorTestChoiceForm = new FormGroup({
    choice: new FormControl<'granted' | 'declined' | ''>('', {
      nonNullable: true, validators: [Validators.required],
    }),
  });
  readonly guardianInvitationForm = new FormGroup({
    guardianName: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.minLength(2)] }),
    guardianEmail: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email] }),
    guardianPhone: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.minLength(3)] }),
    relation: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.minLength(2)] }),
    payer: new FormControl<'guardian' | 'customer' | ''>('', { nonNullable: true, validators: [Validators.required] }),
  });
  readonly guardianSigningForm = new FormGroup({
    fullName: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.minLength(2)] }),
    accepted: new FormControl(false, { nonNullable: true, validators: [Validators.requiredTrue] }),
    hasAuthority: new FormControl(false, { nonNullable: true, validators: [Validators.requiredTrue] }),
  });
  readonly testSigningForm = new FormGroup({
    fullName: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.minLength(2)] }),
    healthConsent: new FormControl<'granted' | 'declined' | ''>('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    accepted: new FormControl(false, { nonNullable: true, validators: [Validators.requiredTrue] }),
  });

  async ngOnInit(): Promise<void> {
    const token = this.route.snapshot.paramMap.get('token');
    if (token) {
      this.guardianMode.set(true);
      this.pending.set(true);
      try {
        const auth = this.firebase.getAuth();
        await auth.authStateReady();
        if (!auth.currentUser) {
          this.guardianNeedsSignIn.set(true);
          this.guardianMessage.set('Log ind med værgens inviterede e-mailadresse, og åbn derefter invitationslinket igen.');
          return;
        }
        await auth.currentUser.reload();
        if (!auth.currentUser.emailVerified) {
          this.guardianMessage.set('Bekræft værgens e-mailadresse, og åbn derefter invitationslinket igen.');
          return;
        }
        this.guardianContract.set(await this.contracts.getGuardianContract(token));
      } catch (error) {
        this.guardianMessage.set(error instanceof Error ? error.message : 'Linket kunne ikke åbnes.');
      } finally {
        this.pending.set(false);
      }
      return;
    }
    await this.loadContractData();
  }

  private async loadContractData(): Promise<void> {
    this.pending.set(true);
    try {
      const [contracts, consents] = await Promise.all([
        this.contracts.getMyContracts(),
        this.contracts.getMyConsents(),
      ]);
      this.contractsList.set(contracts);
      this.consents.set(consents);
      const contractId = this.route.snapshot.paramMap.get('id');
      const selected = 
        contracts.find((contract) => contract.id === contractId) ??
        contracts.find((contract) => contract.status !== 'superseded') ?? contracts[0] ?? null;
      this.selectContract(selected);
    } catch (error) {
      this.toast.open(error instanceof Error ? error.message : 'Kontrakten kunne ikke hentes.', 'error');
    } finally {
      this.pending.set(false);
    }
  }

  selectContract(contract: ContractSummary | null): void {
    this.selectedContract.set(contract);
    this.minorTestChoiceForm.reset();
    this.testSigningForm.reset({
      fullName: contract?.testSigningAttempt?.fullName ?? '',
      healthConsent: contract?.testSigningAttempt?.healthConsent ?? '',
      accepted: false,
    });
  }

  async inviteGuardian(contract: ContractSummary): Promise<void> {
    if (!contract.guardianTestAvailable || this.pending() || this.guardianInvitationForm.invalid) return;
    const form = this.guardianInvitationForm.getRawValue();
    if (!form.payer) return;
    this.pending.set(true);
    try {
      await this.contracts.createGuardianInvitation({ contractId: contract.id, ...form, payer: form.payer });
      this.toast.open('Testinvitationen er gemt i emulatorens e-mail. Bookingen afventer værge.', 'success');
      await this.loadContractData();
    } catch (error) {
      this.toast.open(error instanceof Error ? error.message : 'Testinvitationen kunne ikke oprettes.', 'error');
    } finally {
      this.pending.set(false);
    }
  }

  async signAsGuardian(): Promise<void> {
    const guardian = this.guardianContract();
    const token = this.route.snapshot.paramMap.get('token');
    if (!guardian?.testSigningAvailable || !token || this.pending() || this.guardianSigningForm.invalid) return;
    const form = this.guardianSigningForm.getRawValue();
    this.pending.set(true);
    this.guardianMessage.set('');
    try {
      await this.contracts.signGuardianContract({
        invitationId: guardian.invitationId, token, fullName: form.fullName.trim(),
        accepted: form.accepted, hasAuthority: form.hasAuthority,
      });
      this.guardianSigned.set(true);
    } catch (error) {
      this.guardianMessage.set(error instanceof Error ? error.message : 'Testunderskriften kunne ikke gemmes.');
    } finally {
      this.pending.set(false);
    }
  }

  async archiveGuardianTestContract(contract: ContractSummary): Promise<void> {
    if (!contract.testSigningAvailable && !contract.guardianTestAvailable) return;
    if (this.pending() || (contract.status !== 'test_guardian_signed' &&
        !(contract.status === 'superseded' && contract.guardianTestArchiveAvailable))) return;
    this.pending.set(true);
    try {
      await this.contracts.archiveGuardianTestContract(contract.id);
      this.toast.open('Værgens test-PDF er arkiveret. Forløbet er ikke aktiveret.', 'success');
      await this.loadContractData();
    } catch (error) {
      this.toast.open(error instanceof Error ? error.message : 'Test-PDF’en kunne ikke arkiveres.', 'error');
    } finally {
      this.pending.set(false);
    }
  }

  async signTestContract(contract: ContractSummary): Promise<void> {
    if (!contract.testSigningAvailable || this.pending() || this.testSigningForm.invalid) return;
    const { fullName, healthConsent } = this.testSigningForm.getRawValue();
    if (!healthConsent) return;
    this.pending.set(true);
    try {
      await this.contracts.signContract({
        contractId: contract.id,
        fullName: fullName.trim(),
        accepted: true,
        idempotencyKey: crypto.randomUUID(),
        consents: { health: healthConsent },
      });
      this.toast.open('Testunderskrift og PDF-arkiv er gennemført. Forløbet er ikke aktiveret.', 'success');
      await this.loadContractData();
    } catch (error) {
      this.toast.open(error instanceof Error ? error.message : 'Testunderskriften kunne ikke gemmes.', 'error');
    } finally {
      this.pending.set(false);
    }
  }

  async revokeConsent(consent: ConsentSummary): Promise<void> {
    this.pending.set(true);
    try {
      await this.contracts.revokeConsent(consent.id);
      this.toast.open('Samtykket er tilbagekaldt.', 'success');
      await this.loadContractData();
    } catch (error) {
      this.toast.open(error instanceof Error ? error.message : 'Samtykket kunne ikke tilbagekaldes.', 'error');
    } finally {
      this.pending.set(false);
    }
  }

  async saveMinorTestChoice(contract: ContractSummary): Promise<void> {
    const choice = this.minorTestChoiceForm.controls.choice.value;
    if (!contract.guardianTestAvailable || contract.status !== 'test_guardian_signed' || !choice || this.pending()) return;
    await this.updateMinorTestChoice(contract.id, choice);
  }

  minorTestChoiceStatus(contractId: string, role: 'customer' | 'guardian'): string {
    const consent = this.consents().find((item) => item.contractId === contractId && item.testMinorRole === role);
    if (!consent) return testMinorHealthChoiceLabel('not_decided');
    const status = consent.status;
    return testMinorHealthChoiceLabel(
      status === 'test_granted' || status === 'test_declined' || status === 'test_revoked' ? status : 'unavailable',
    );
  }

  async revokeMinorTestChoice(consent: ConsentSummary): Promise<void> {
    if (consent.testMinorRole !== 'customer' || consent.status !== 'test_granted' ||
        !consent.contractId || this.pending()) return;
    await this.updateMinorTestChoice(consent.contractId, 'revoked');
  }

  private async updateMinorTestChoice(contractId: string, choice: 'granted' | 'declined' | 'revoked'): Promise<void> {
    this.pending.set(true);
    try {
      await this.contracts.recordMinorTestHealthChoice(contractId, 'customer', choice);
      this.toast.open('Dit testvalg er gemt. Forløbet er ikke aktiveret.', 'success');
      await this.loadContractData();
    } catch (error) {
      this.toast.open(error instanceof Error ? error.message : 'Testvalget kunne ikke gemmes.', 'error');
    } finally {
      this.pending.set(false);
    }
  }

  async downloadContract(): Promise<void> {
    const contract = this.selectedContract();
    if (!contract) return;
    this.pending.set(true);
    try {
      const result = await this.contracts.getContractDownloadUrl(contract.id);
      window.location.assign(result.url);
    } catch (error) {
      this.toast.open(error instanceof Error ? error.message : 'PDF-filen kunne ikke åbnes.', 'error');
    } finally {
      this.pending.set(false);
    }
  }

  async printDraft(): Promise<void> {
    const selected = this.selectedContract();
    if (!selected || selected.status !== 'draft' || this.pending()) return;
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      this.toast.open('Tillad pop op-vinduer for at udskrive kladden.', 'error');
      return;
    }
    printWindow.opener = null;
    printWindow.document.body.textContent = 'Henter kontraktkladden…';
    this.pending.set(true);
    try {
      const contracts = await this.contracts.getMyContracts();
      const current = contracts.find((contract) => contract.id === selected.id);
      if (!current || current.status !== 'draft' || !current.acceptedDocumentText) {
        this.contractsList.set(contracts);
        this.selectedContract.set(current ?? null);
        throw new Error('Kladden er ændret eller findes ikke længere. Vælg den aktuelle aftale.');
      }
      if (printWindow.closed) return;
      this.contractsList.set(contracts);
      this.selectedContract.set(current);
      renderDraftContractPrint(printWindow.document, current);
      printWindow.focus();
      printWindow.print();
    } catch (error) {
      if (!printWindow.closed) printWindow.close();
      this.toast.open(error instanceof Error ? error.message : 'Kladden kunne ikke udskrives.', 'error');
    } finally {
      this.pending.set(false);
    }
  }

}
