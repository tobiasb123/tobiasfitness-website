import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { UserProfile } from '@models/auth/interfaces';
import { Booking } from '@models/booking/interfaces';
import { PendingCustomerProgram } from '@models/booking/customer-program';
import { calculateProgramPrice, isValidProgramSelection, ProgramPriceQuote } from '@models/booking/program-price';
import { BookingFacade } from '@modules/booking';
import { AdminFunctionsService } from '../../services/admin-functions.service';
import { formatPriceOre } from '../../../core/helpers/format-price';

@Component({
  selector: 'app-admin-pricing',
  imports: [ReactiveFormsModule],
  templateUrl: './admin-pricing.component.html',
  styleUrl: './admin-pricing.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminPricingComponent implements OnInit {
  private readonly admin = inject(AdminFunctionsService);
  private readonly bookingFacade = inject(BookingFacade);
  readonly profiles = input.required<UserProfile[]>();
  readonly bookings = input.required<Booking[]>();
  readonly formatOre = formatPriceOre;
  readonly customerId = new FormControl('', { nonNullable: true, validators: [Validators.required] });
  readonly months = new FormControl<number>(1, { nonNullable: true, validators: [
    Validators.required, Validators.min(1), Validators.max(12),
  ] });
  readonly sessionsPerWeek = new FormControl<number>(1, { nonNullable: true, validators: [
    Validators.required, Validators.min(1), Validators.max(4),
  ] });
  readonly discount = new FormControl<number>(0, { nonNullable: true, validators: [
    Validators.required, Validators.min(0), Validators.max(100),
  ] });
  readonly form = new FormGroup({
    customerId: this.customerId,
    months: this.months,
    sessionsPerWeek: this.sessionsPerWeek,
    discount: this.discount,
  });
  private readonly monthsValue = toSignal(this.months.valueChanges, { initialValue: this.months.value });
  private readonly sessionsValue = toSignal(this.sessionsPerWeek.valueChanges, { initialValue: this.sessionsPerWeek.value });
  private readonly discountValue = toSignal(this.discount.valueChanges, { initialValue: this.discount.value });
  readonly preview = computed(() => {
    const months = this.monthsValue();
    const sessions = this.sessionsValue();
    const discount = this.discountValue();
    const basisPoints = Math.round(discount * 100);
    return isValidProgramSelection(months, sessions) && Number.isFinite(discount) &&
      basisPoints >= 0 && basisPoints <= 10000 && Math.abs(discount * 100 - basisPoints) <= 0.000001
      ? calculateProgramPrice(months, sessions, basisPoints) : null;
  });
  readonly quotes = signal<ProgramPriceQuote[]>([]);
  readonly programs = signal<PendingCustomerProgram[]>([]);
  readonly quoteId = new FormControl('', { nonNullable: true, validators: [Validators.required] });
  readonly bookingId = new FormControl('', { nonNullable: true, validators: [Validators.required] });
  readonly programForm = new FormGroup({ quoteId: this.quoteId, bookingId: this.bookingId });
  readonly contractProgramId = new FormControl('', { nonNullable: true, validators: [Validators.required] });
  readonly contractStart = new FormControl('', { nonNullable: true, validators: [Validators.required] });
  readonly contractEnd = new FormControl('', { nonNullable: true, validators: [Validators.required] });
  readonly contractForm = new FormGroup({
    programId: this.contractProgramId, startDate: this.contractStart, endDate: this.contractEnd,
  });
  private readonly selectedQuoteId = toSignal(this.quoteId.valueChanges, { initialValue: '' });
  private readonly selectedContractProgramId = toSignal(this.contractProgramId.valueChanges, { initialValue: '' });
  readonly availableQuotes = computed(() => this.quotes().filter((quote) => !quote.trainingProgramId));
  readonly selectedContractProgram = computed(() =>
    this.programs().find((program) => program.id === this.selectedContractProgramId()));
  readonly matchingBookings = computed(() => {
    const quote = this.availableQuotes().find((item) => item.id === this.selectedQuoteId());
    if (!quote) return [];
    const sessionsPerWeek = quote.sessionsPerWeek ?? quote.sessions / (quote.months * 4);
    return this.bookings().filter((booking) =>
      booking.uid === quote.customerId && booking.status === 'confirmed' && !!booking.serviceId &&
      !booking.trainingProgramId && !this.programs().some((program) => program.firstBookingId === booking.id) &&
      booking.programSelection?.months === quote.months &&
      booking.programSelection.sessionsPerWeek === sessionsPerWeek);
  });
  readonly loading = signal(false);
  readonly loaded = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly success = signal('');
  readonly sortedQuotes = computed(() => [...this.quotes()].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)));

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  async load(): Promise<void> {
    if (this.loading() || this.saving()) return;
    this.loading.set(true);
    this.error.set('');
    try {
      const [quotes, programs] = await Promise.all([
        this.admin.getPriceQuotes(),
        this.admin.getPendingPrograms(),
      ]);
      this.quotes.set(quotes);
      this.programs.set(programs);
      this.loaded.set(true);
    } catch (error) {
      this.loaded.set(false);
      this.error.set(error instanceof Error ? error.message : 'Priskladder og forløb kunne ikke hentes');
    } finally {
      this.loading.set(false);
    }
  }

  async createProgram(): Promise<void> {
    if (this.saving() || !this.loaded() || this.loading()) return;
    const quote = this.availableQuotes().find((item) => item.id === this.quoteId.value);
    const booking = this.matchingBookings().find((item) => item.id === this.bookingId.value);
    if (!quote || !booking) {
      this.error.set('Vælg en priskladde og en passende booking til samme kunde.');
      return;
    }
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    try {
      const program = await this.admin.createPendingProgram({ quoteId: quote.id, bookingId: booking.id });
      this.programs.update((programs) => [program, ...programs]);
      this.quotes.update((quotes) => quotes.map((item) =>
        item.id === quote.id ? { ...item, trainingProgramId: program.id } : item));
      this.bookingFacade.updateBooking({ ...booking, trainingProgramId: program.id });
      this.quoteId.setValue('');
      this.bookingId.setValue('');
      this.success.set('Forløbet er oprettet som afventende. Prisen er ikke accepteret, og ingen betaling er oprettet.');
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Forløbet kunne ikke oprettes');
    } finally {
      this.saving.set(false);
    }
  }

  onContractProgramChange(): void {
    const program = this.programs().find((item) => item.id === this.contractProgramId.value);
    this.contractStart.setValue(program?.contractDraft?.startDate ?? '');
    this.contractEnd.setValue(program?.contractDraft?.endDate ?? '');
  }

  async createContractDraft(): Promise<void> {
    if (this.saving() || !this.loaded() || this.loading()) return;
    const program = this.programs().find((item) => item.id === this.contractProgramId.value);
    if (!program || program.linkedBookingStatus !== 'confirmed' || (program.contractId && !program.contractDraft) ||
        !this.contractStart.value || !this.contractEnd.value ||
        this.contractEnd.value < this.contractStart.value) {
      this.error.set('Vælg et forløb med en bekræftet første booking, en redigerbar kladde og gyldige datoer.');
      return;
    }
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    try {
      const contract = await this.admin.createProgramContractDraft({
        trainingProgramId: program.id, startDate: this.contractStart.value, endDate: this.contractEnd.value,
        ...(program.contractId ? { replacesContractId: program.contractId } : {}),
      });
      const contractDraft = { startDate: this.contractStart.value, endDate: this.contractEnd.value };
      this.programs.update((programs) => programs.map((item) =>
        item.id === program.id ? { ...item, contractId: contract.id, contractDraft } : item));
      this.contractForm.reset({ programId: '', startDate: '', endDate: '' });
      this.success.set('Kontraktkladden er gemt. Den er ikke underskrevet, og forløbet er ikke aktiveret.');
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Kontraktkladden kunne ikke oprettes');
    } finally {
      this.saving.set(false);
    }
  }

  async create(): Promise<void> {
    if (this.saving() || !this.loaded() || this.loading()) return;
    const percent = this.discount.value;
    const basisPoints = Math.round(percent * 100);
    if (!this.customerId.valid || !isValidProgramSelection(this.months.value, this.sessionsPerWeek.value) ||
        !this.discount.valid || !Number.isFinite(percent) ||
        Math.abs(basisPoints - percent * 100) > 0.000001) {
      this.error.set('Vælg en kunde, 1–12 måneder, 1–4 træninger pr. uge og en rabat fra 0 til 100 % med højst to decimaler.');
      return;
    }
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    try {
      const quote = await this.admin.createPriceQuote({
        customerId: this.customerId.value,
        months: this.months.value,
        sessionsPerWeek: this.sessionsPerWeek.value,
        discountBasisPoints: basisPoints,
      });
      this.quotes.update((quotes) => [quote, ...quotes]);
      this.success.set('Priskladden er gemt. Den er ikke en accepteret aftale.');
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Priskladden kunne ikke gemmes');
    } finally {
      this.saving.set(false);
    }
  }

  customerName(customerId: string): string {
    const profile = this.profiles().find((item) => item.uid === customerId);
    return profile ? `${profile.firstName} ${profile.lastName}` : customerId;
  }

}
