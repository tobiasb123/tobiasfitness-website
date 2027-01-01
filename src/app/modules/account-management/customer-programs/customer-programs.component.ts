import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input, signal } from '@angular/core';
import { RouterModule } from '@angular/router';
import { CustomerPendingProgramSummary, CustomerPendingProgramsResponse, testMinorHealthChoiceLabel } from '@models/booking/customer-program';
import { FirebaseService } from '@modules/firebase';

@Component({
  selector: 'app-customer-programs',
  imports: [RouterModule],
  templateUrl: './customer-programs.component.html',
  styles: [`
    :host { display: block; width: 100%; color: #0f172a; line-height: 1.6; }
    h3 { margin: 0 0 0.5rem; color: #0f172a; font-size: 1.2rem; }
    article { border: 1px solid #cfe8ff; border-radius: 16px; margin: 1rem 0; padding: 1.25rem;
      background: linear-gradient(135deg, #f8fbff, #e9f5ff); overflow-wrap: anywhere; }
    article h4 { margin: 0 0 0.5rem; font-size: 1.1rem; }
    article p { margin: 0.5rem 0; }
    article a { display: inline-block; margin: 0.5rem 1rem 0.5rem 0; color: #1d4ed8; font-weight: 600; }
    button { min-height: 44px; padding: 0.65rem 1rem; border: 1px solid #1d4ed8;
      border-radius: 10px; background: #fff; color: #1e40af; font: inherit; font-weight: 600; cursor: pointer; }
    button:disabled { border-color: #94a3b8; color: #475569; cursor: not-allowed; }
    :is(a, button):focus-visible { outline: 3px solid #2563eb; outline-offset: 3px; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CustomerProgramsComponent {
  readonly testMinorHealthChoiceLabel = testMinorHealthChoiceLabel;
  private readonly firebase = inject(FirebaseService);
  readonly customerId = input.required<string>();
  readonly programs = signal<CustomerPendingProgramSummary[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly completedCustomerId = signal('');
  private request = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.request++);
    effect(() => {
      const customerId = this.customerId();
      void this.load(customerId);
    });
  }

  async load(customerId = this.customerId()): Promise<void> {
    const request = ++this.request;
    this.programs.set([]);
    this.completedCustomerId.set('');
    this.loading.set(true);
    this.error.set('');
    try {
      const result = await this.firebase.httpGet<CustomerPendingProgramsResponse>('customerPrograms-getMyPendingPrograms');
      if (request !== this.request || this.customerId() !== customerId) return;
      if (result.customerId !== customerId) throw new Error('Forløbene kunne ikke knyttes til din konto. Prøv igen.');
      this.programs.set(result.programs);
    } catch (error) {
      if (request !== this.request || this.customerId() !== customerId) return;
      this.error.set(error instanceof Error ? error.message : 'Dine forløb kunne ikke hentes.');
    } finally {
      if (request === this.request && this.customerId() === customerId) {
        this.completedCustomerId.set(customerId);
        this.loading.set(false);
      }
    }
  }
}
