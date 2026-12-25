import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { ReactiveFormsModule, FormControl, Validators } from '@angular/forms';
import { environment } from '@environments';
import { ToastService } from '../../../core/services/toast/toast.service';
import { AdminFunctionsService } from '../../services/admin-functions.service';

interface FeeRecord {
  id: string;
  customerId: string;
  bookingId: string;
  trainingProgramId: string;
  type: 'cancellation' | 'no_show';
  originalSessionPriceOre: number;
  percentage: number;
  amountOre: number;
  reason: string;
  status: 'pending' | 'attached' | 'paid' | 'waived' | 'cancelled';
  nextPaymentId?: string;
  createdAt: string;
}

interface PaymentRecord {
  id: string;
  customerId: string;
  trainingProgramId: string;
  period: string;
  baseAmountOre: number;
  feeAmountOre: number;
  adjustmentOre: number;
  totalAmountOre: number;
  paidAmountOre: number;
  status: 'pending' | 'partially_paid' | 'paid' | 'overdue' | 'cancelled' | 'refunded';
  paymentReference?: string;
}

@Component({
  selector: 'app-admin-fees',
  imports: [ReactiveFormsModule],
  templateUrl: './admin-fees.component.html',
  styleUrl: './admin-fees.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminFeesComponent implements OnInit {
  private readonly adminFunctions = inject(AdminFunctionsService);
  private readonly toast = inject(ToastService);
  readonly demoMode = environment.type === 'developmentFunc';
  readonly fees = signal<FeeRecord[]>([]);
  readonly payments = signal<PaymentRecord[]>([]);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly saving = signal(false);
  readonly selectedPaymentIds = signal<string[]>([]);

  readonly waiverReason = new FormControl('', [Validators.required]);
  readonly paymentCustomerId = new FormControl('', [Validators.required]);
  readonly paymentProgramId = new FormControl('', [Validators.required]);
  readonly paymentPeriod = new FormControl('', [Validators.required]);
  readonly paymentBaseOre = new FormControl<number>(0, [Validators.required, Validators.min(0)]);
  readonly paymentReference = new FormControl('');
  readonly feeCustomerId = new FormControl('', [Validators.required]);
  readonly feeBookingId = new FormControl('', [Validators.required]);
  readonly feeProgramId = new FormControl('', [Validators.required]);
  readonly feeType = new FormControl<'cancellation' | 'no_show'>('cancellation', [Validators.required]);
  readonly feeOriginalOre = new FormControl<number>(0, [Validators.required, Validators.min(0)]);
  readonly feePercentage = new FormControl<number>(50, [Validators.required, Validators.min(1), Validators.max(100)]);
  readonly feeReason = new FormControl('', [Validators.required]);

  readonly unpaidFees = computed(() => this.fees().filter((fee) =>
    fee.status === 'pending' || fee.status === 'attached'));
  readonly pendingPayments = computed(() => this.payments().filter((payment) =>
    payment.status === 'pending' || payment.status === 'partially_paid' || payment.status === 'overdue'));

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  async load(): Promise<void> {
    if (this.loading()) return;
    this.loading.set(true);
    this.error.set('');
    try {
      const [fees, payments] = await Promise.all([
        this.adminFunctions.getFees(),
        this.adminFunctions.getPayments(),
      ]);
      this.fees.set(fees as unknown as FeeRecord[]);
      this.payments.set(payments as unknown as PaymentRecord[]);
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Gebyrer og betalinger kunne ikke hentes');
    } finally {
      this.loading.set(false);
    }
  }

  async waive(fee: FeeRecord): Promise<void> {
    const reason = window.prompt('Begrundelse for frafald', this.waiverReason.value || '');
    if (!reason?.trim()) return;
    if (!window.confirm(`Frafald gebyr på ${this.formatOre(fee.amountOre)}?`)) return;
    this.saving.set(true);
    try {
      await this.adminFunctions.waiveFee(fee.id, reason.trim());
      await this.load();
      this.toast.open('Gebyr er frafaldet', 'success');
    } catch (error) {
      this.toast.open(error instanceof Error ? error.message : 'Gebyr kunne ikke frafaldes', 'error');
    } finally {
      this.saving.set(false);
    }
  }

  async createFee(): Promise<void> {
    if (!this.feeCustomerId.value || !this.feeBookingId.value || !this.feeProgramId.value ||
        !this.feeReason.value?.trim() || this.feeOriginalOre.value === null ||
        this.feePercentage.value === null) {
      this.toast.open('Udfyld alle gebyrfelter', 'error');
      return;
    }
    this.saving.set(true);
    try {
      await this.adminFunctions.createFee({
        customerId: this.feeCustomerId.value,
        bookingId: this.feeBookingId.value,
        trainingProgramId: this.feeProgramId.value,
        type: this.feeType.value ?? 'cancellation',
        originalSessionPriceOre: this.feeOriginalOre.value,
        percentage: this.feePercentage.value,
        reason: this.feeReason.value.trim(),
      });
      await this.load();
      this.toast.open('Gebyr er registreret', 'success');
      this.feeReason.setValue('');
    } catch (error) {
      this.toast.open(error instanceof Error ? error.message : 'Gebyr kunne ikke registreres', 'error');
    } finally {
      this.saving.set(false);
    }
  }

  async createPayment(): Promise<void> {
    if (!this.paymentCustomerId.value || !this.paymentProgramId.value ||
        !/^\d{4}-\d{2}$/.test(this.paymentPeriod.value || '') ||
        this.paymentBaseOre.value === null) {
      this.toast.open('Udfyld kunde, forløb, periode og grundbeløb', 'error');
      return;
    }
    this.saving.set(true);
    try {
      await this.adminFunctions.createPayment({
        customerId: this.paymentCustomerId.value,
        trainingProgramId: this.paymentProgramId.value,
        period: this.paymentPeriod.value,
        baseAmountOre: this.paymentBaseOre.value,
      });
      await this.load();
      this.toast.open('Månedlig betaling er oprettet', 'success');
    } catch (error) {
      this.toast.open(error instanceof Error ? error.message : 'Betaling kunne ikke oprettes', 'error');
    } finally {
      this.saving.set(false);
    }
  }

  toggleFee(feeId: string): void {
    this.selectedPaymentIds.update((ids) =>
      ids.includes(feeId) ? ids.filter((id) => id !== feeId) : [...ids, feeId]);
  }

  async attach(payment: PaymentRecord): Promise<void> {
    if (!this.selectedPaymentIds().length) {
      this.toast.open('Vælg mindst ét gebyr', 'error');
      return;
    }
    this.saving.set(true);
    try {
      await this.adminFunctions.attachFeesToPayment(payment.id, this.selectedPaymentIds());
      this.selectedPaymentIds.set([]);
      await this.load();
      this.toast.open('Gebyrer er knyttet', 'success');
    } catch (error) {
      this.toast.open(error instanceof Error ? error.message : 'Gebyrer kunne ikke knyttes', 'error');
    } finally {
      this.saving.set(false);
    }
  }

  async markPaid(payment: PaymentRecord): Promise<void> {
    const reference = this.paymentReference.value?.trim();
    if (!window.confirm(`Marker betaling på ${this.formatOre(payment.totalAmountOre)} kr. som betalt?`)) return;
    this.saving.set(true);
    try {
      await this.adminFunctions.markPaymentPaid({
        paymentId: payment.id,
        paidAmountOre: payment.totalAmountOre,
        paymentReference: reference || undefined,
      });
      await this.load();
      this.toast.open('Betaling er markeret som betalt', 'success');
    } catch (error) {
      this.toast.open(error instanceof Error ? error.message : 'Betaling kunne ikke opdateres', 'error');
    } finally {
      this.saving.set(false);
    }
  }

  formatOre(amountOre: number): string {
    return (amountOre / 100).toLocaleString('da-DK', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  formatStatus(status: string): string {
    const labels: Record<string, string> = {
      pending: 'Afventer', attached: 'Knyttet', paid: 'Betalt', waived: 'Frafaldet',
      cancelled: 'Annulleret', partially_paid: 'Delvist betalt', overdue: 'Forfalden',
    };
    return labels[status] ?? status;
  }
}
