import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { FirebaseService } from '@modules/firebase';
import { ToastService } from '../core/services/toast/toast.service';
import { ConsentSummary, ContractService, ContractSummary } from './services/contract.service';

@Component({
  selector: 'app-contract',
  imports: [RouterModule],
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
  } | null>(null);
  readonly pending = signal(false);
  readonly guardianMode = signal(false);
  readonly guardianMessage = signal('');
  readonly guardianNeedsSignIn = signal(false);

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
      this.selectedContract.set(
        contracts.find((contract) => contract.id === contractId) ?? contracts[0] ?? null,
      );
    } catch (error) {
      this.toast.open(error instanceof Error ? error.message : 'Kontrakten kunne ikke hentes.', 'error');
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

}
