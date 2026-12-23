import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { FirebaseService } from '@modules/firebase';
import { AuthFunctionsService } from '@modules/auth';
import { ToastService } from '../core/services/toast/toast.service';
import { ConsentSummary, ContractService, ContractSummary } from './services/contract.service';

@Component({
  selector: 'app-contract',
  imports: [ReactiveFormsModule, RouterModule],
  templateUrl: './contract.component.html',
  styleUrl: './contract.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ContractComponent {
  routeToken = signal('');
  private readonly route = inject(ActivatedRoute);
  private readonly contracts = inject(ContractService);
  private readonly auth = inject(AuthFunctionsService);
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
  } | null>(null);
  readonly pending = signal(false);
  readonly guardianMode = signal(false);
  readonly guardianMessage = signal('');
  readonly guardianNeedsSignIn = signal(false);

  readonly form = new FormGroup({
    accepted: new FormControl(false, [Validators.requiredTrue]),
    healthConsent: new FormControl(false),
    imageConsent: new FormControl(false),
    marketingMaterials: new FormControl('', []),
    startBeforeCoolingOff: new FormControl(false),
    fullName: new FormControl('', [Validators.required, Validators.pattern(/.*\S.*\S.*/)]),
  });

  readonly guardianForm = new FormGroup({
    accepted: new FormControl(false, [Validators.requiredTrue]),
    fullName: new FormControl('', [Validators.required, Validators.pattern(/.*\S.*\S.*/)]),
  });

  async ngOnInit(): Promise<void> {
    const token = this.route.snapshot.paramMap.get('token');
    if (token) {
      this.guardianMode.set(true);
      this.routeToken.set(token);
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
      this.selectedContract.set(
        contracts.find((contract) => contract.id === contractId) ?? contracts[0] ?? null,
      );
    } catch (error) {
      this.toast.open(error instanceof Error ? error.message : 'Kontrakten kunne ikke hentes.', 'error');
    } finally {
      this.pending.set(false);
    }
  }

  async signContract(event?: SubmitEvent): Promise<void> {
    event?.preventDefault();
    const contract = this.selectedContract();
    if (!contract || this.pending()) {
      return;
    }
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.toast.open('Kontrakten og de relevante felter skal accepteres aktivt.', 'error');
      return;
    }
    const authUser = this.firebase.getAuth().currentUser;
    if (!authUser?.emailVerified) {
      this.toast.open('Din e-mailadresse skal bekræftes, før du kan underskrive.', 'error');
      return;
    }
    this.pending.set(true);
    try {
      const contractId = contract.id;
      if (this.form.controls.healthConsent.value) {
        await this.contracts.registerConsent({
          contractId,
          type: 'health',
          granted: true,
          details: { purpose: 'Sikker træningsplanlægning' },
        });
      }
      if (this.form.controls.imageConsent.value) {
        await this.contracts.registerConsent({
          contractId,
          type: 'image_video',
          granted: true,
          details: {
            materials: this.form.controls.marketingMaterials.value
              ? [this.form.controls.marketingMaterials.value]
              : [],
            platforms: ['TBFitness\' hjemmeside', 'organiske sociale medier'],
          },
        });
      }
      if (this.form.controls.startBeforeCoolingOff.value) {
        await this.contracts.registerConsent({
          contractId,
          type: 'start_before_cooling_off',
          granted: true,
          details: { requestedStartBeforeCoolingOffExpiry: true },
        });
      }
      await this.contracts.signContract({
        contractId,
        fullName: this.form.controls.fullName.value ?? '',
        accepted: true,
        idempotencyKey: crypto.randomUUID(),
      });
      this.toast.open('Kontrakten er underskrevet.', 'success');
      await this.loadContractData();
    } catch (error) {
      this.toast.open(error instanceof Error ? error.message : 'Kontrakten kunne ikke underskrives.', 'error');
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

  async signGuardianContract(token: string, event?: SubmitEvent): Promise<void> {
    event?.preventDefault();
    const invitation = this.guardianContract();
    if (!invitation || this.pending()) return;
    if (this.guardianForm.invalid) {
      this.guardianForm.markAllAsTouched();
      return;
    }
    this.pending.set(true);
    try {
      await this.contracts.signGuardianContract({
        invitationId: invitation.invitationId,
        token,
        fullName: this.guardianForm.controls.fullName.value ?? '',
      });
      this.toast.open('Værgeunderskriften er registreret.', 'success');
    } catch (error) {
      this.toast.open(error instanceof Error ? error.message : 'Underskriften kunne ikke registreres.', 'error');
    } finally {
      this.pending.set(false);
    }
  }

  profileName(): string {
    const profile = this.auth.currentUserProfile();
    return `${profile?.firstName ?? ''} ${profile?.lastName ?? ''}`.trim();
  }
}
