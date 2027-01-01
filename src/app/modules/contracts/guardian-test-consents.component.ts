import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { testMinorHealthChoiceLabel } from '@models/booking/customer-program';
import { ContractService, GuardianTestHealthChoice } from './services/contract.service';

@Component({
  selector: 'app-guardian-test-consents',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './contract.component.scss',
  template: `
    <main class="contract-page">
      <section class="contract-card" aria-labelledby="guardian-choices-heading">
      <a class="back-link" routerLink="/account-management">← Tilbage til konto</a>
      <h1 id="guardian-choices-heading">Værgens testvalg</h1>
      <p class="page-intro">Her kan du se og ændre dine egne testvalg om helbredsoplysninger.</p>
      <p class="draft-note">TESTMILJØ: Brug kun fiktive data, og indtast ingen helbredsoplysninger.
        Dit valg er uafhængigt af kundens og afgør ikke juridisk gyldighed. Det ændrer ikke PDF'en eller aktiverer forløbet.</p>
      @if (loading()) {
        <p role="status">Henter testvalg...</p>
      } @else if (error()) {
        <p role="alert">{{ error() }}</p>
      } @else if (!choices().length) {
        <p>Du har ingen underskrevne værgetestaftaler.</p>
      }
      @for (item of choices(); track item.contractId) {
        <section class="choice-card" [attr.aria-labelledby]="'choice-title-' + item.contractId">
          <h2 [id]="'choice-title-' + item.contractId">Testaftale</h2>
          <p class="contract-meta">Aftale-ID: {{ item.contractId }}</p>
          @if (item.contractStatus === 'superseded') { <p class="draft-note">Aftalen er erstattet. Du kan stadig tilbagekalde et tidligere ja.</p> }
          <p class="choice-summary">Dit testvalg: <strong>{{ statusLabel(item.status) }}</strong></p>
          @if (item.contractStatus === 'test_guardian_signed') {
            <fieldset [disabled]="saving()">
              <legend>Vælg særskilt testvalg</legend>
              <label>
                <input type="radio" [name]="'choice-' + item.contractId"
                  [checked]="selected()[item.contractId] === 'granted'"
                  (change)="select(item.contractId, 'granted')" />
                Jeg siger ja til testformålet.
              </label>
              <label>
                <input type="radio" [name]="'choice-' + item.contractId"
                  [checked]="selected()[item.contractId] === 'declined'"
                  (change)="select(item.contractId, 'declined')" />
                Jeg siger nej til testformålet.
              </label>
            </fieldset>
            <button type="button" [disabled]="saving() || !selected()[item.contractId]"
              (click)="save(item.contractId)">Gem mit testvalg</button>
          }
          @if (item.status === 'test_granted') {
            <button type="button" [disabled]="saving()" (click)="revoke(item.contractId)">Tilbagekald mit testvalg</button>
          }
        </section>
      }
      @if (saveError()) { <p role="alert">{{ saveError() }}</p> }
      @if (message()) { <p role="status">{{ message() }}</p> }
      </section>
    </main>
  `,
})
export class GuardianTestConsentsComponent implements OnInit {
  readonly statusLabel = testMinorHealthChoiceLabel;
  private readonly contracts = inject(ContractService);
  readonly choices = signal<GuardianTestHealthChoice[]>([]);
  readonly selected = signal<Record<string, 'granted' | 'declined'>>({});
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly saveError = signal('');
  readonly message = signal('');

  async ngOnInit(): Promise<void> {
    try {
      this.choices.set(await this.contracts.getMyGuardianTestHealthChoices());
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Kunne ikke hente værgens testvalg.');
    } finally {
      this.loading.set(false);
    }
  }

  select(contractId: string, choice: 'granted' | 'declined'): void {
    this.selected.update((selected) => ({ ...selected, [contractId]: choice }));
  }

  async save(contractId: string): Promise<void> {
    const choice = this.selected()[contractId];
    if (choice) await this.update(contractId, choice);
  }

  async revoke(contractId: string): Promise<void> {
    await this.update(contractId, 'revoked');
  }

  private async update(contractId: string, choice: 'granted' | 'declined' | 'revoked'): Promise<void> {
    if (this.saving()) return;
    this.saving.set(true);
    this.saveError.set('');
    this.message.set('');
    try {
      const result = await this.contracts.recordMinorTestHealthChoice(contractId, 'guardian', choice);
      this.choices.update((items) => items.map((item) =>
        item.contractId === contractId ? { ...item, status: result.status } : item));
      this.selected.update((selected) => {
        const next = { ...selected };
        delete next[contractId];
        return next;
      });
      this.message.set('Dit testvalg er gemt.');
    } catch (error) {
      this.saveError.set(error instanceof Error ? error.message : 'Kunne ikke gemme testvalget.');
    } finally {
      this.saving.set(false);
    }
  }
}
