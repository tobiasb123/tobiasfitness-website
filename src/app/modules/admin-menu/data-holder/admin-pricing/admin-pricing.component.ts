import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { UserProfile } from '@models/auth/interfaces';
import { Booking } from '@models/booking/interfaces';
import { PendingCustomerProgram, TestHealthAssessmentOutcome, testMinorHealthChoiceLabel } from '@models/booking/customer-program';
import { calculateProgramPrice, isValidProgramSelection, programEndDate, ProgramPriceQuote } from '@models/booking/program-price';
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
  readonly testMinorHealthChoiceLabel = testMinorHealthChoiceLabel;
  private readonly admin = inject(AdminFunctionsService);
  private readonly bookingFacade = inject(BookingFacade);
  readonly profiles = input.required<UserProfile[]>();
  readonly bookings = input.required<Booking[]>();
  readonly formatOre = formatPriceOre;
  readonly quotes = signal<ProgramPriceQuote[]>([]);
  readonly programs = signal<PendingCustomerProgram[]>([]);
  readonly sortControl = new FormControl<'booking' | 'start' | 'end' | 'customer'>('booking', { nonNullable: true });
  private readonly sortValue = toSignal(this.sortControl.valueChanges, { initialValue: 'booking' });
  readonly sortedPrograms = computed(() => {
    const sort = this.sortValue();
    const dateFor = (program: PendingCustomerProgram): string =>
      sort === 'start' ? program.contractDraft?.startDate ?? '' :
      sort === 'end' ? program.contractDraft?.endDate ?? '' :
      program.firstBookingDate ?? this.bookings().find((booking) => booking.id === program.firstBookingId)?.date ?? '';
    return [...this.programs()].sort((first, second) => sort === 'customer'
      ? this.customerName(first.customerId).localeCompare(this.customerName(second.customerId), 'da')
      : (dateFor(first) || '9999').localeCompare(dateFor(second) || '9999'));
  });
  readonly editingProgramId = signal('');
  readonly editStart = new FormControl('', { nonNullable: true, validators: [Validators.required] });
  readonly editMonths = new FormControl(1, { nonNullable: true });
  readonly editSessions = new FormControl(1, { nonNullable: true });
  readonly editDiscount = new FormControl(0, { nonNullable: true });
  readonly editForm = new FormGroup({
    startDate: this.editStart, months: this.editMonths, sessionsPerWeek: this.editSessions, discount: this.editDiscount,
  });
  private readonly editMonthsValue = toSignal(this.editMonths.valueChanges, { initialValue: 1 });
  private readonly editSessionsValue = toSignal(this.editSessions.valueChanges, { initialValue: 1 });
  private readonly editDiscountValue = toSignal(this.editDiscount.valueChanges, { initialValue: 0 });
  readonly editPreview = computed(() => {
    const months = this.editMonthsValue();
    const sessions = this.editSessionsValue();
    const discount = this.editDiscountValue();
    const basisPoints = Math.round(discount * 100);
    return isValidProgramSelection(months, sessions) && Number.isFinite(discount) &&
      basisPoints >= 0 && basisPoints <= 10000 && Math.abs(discount * 100 - basisPoints) <= 0.000001
      ? calculateProgramPrice(months, sessions, basisPoints) : null;
  });
  readonly assessmentChoices = signal<Record<string, TestHealthAssessmentOutcome | undefined>>({});
  readonly replacementProgramId = new FormControl('', { nonNullable: true });
  readonly replacementBookingId = new FormControl('', { nonNullable: true });
  readonly replacementForm = new FormGroup({
    programId: this.replacementProgramId, bookingId: this.replacementBookingId,
  });
  private readonly selectedReplacementProgramId = toSignal(
    this.replacementProgramId.valueChanges, { initialValue: '' },
  );
  readonly programsNeedingReplacement = computed(() => this.programs().filter((program) =>
    program.linkedBookingStatus === 'cancelled' &&
    program.bookingReview?.reason === 'first_booking_cancelled'));
  readonly selectedReplacementProgram = computed(() =>
    this.programsNeedingReplacement().find((program) => program.id === this.selectedReplacementProgramId()));
  readonly replacementBookings = computed(() => {
    const program = this.selectedReplacementProgram();
    if (!program) return [];
    return this.bookings().filter((booking) =>
      booking.uid === program.customerId &&
      (booking.status === 'confirmed' || (booking.status === 'awaiting_guardian' && booking.testGuardianPending === true)) &&
      booking.serviceId === program.serviceId && !booking.trainingProgramId &&
      (!program.contractDraft || (booking.date >= program.contractDraft.startDate &&
        booking.date <= program.contractDraft.endDate)) &&
      !this.programs().some((item) => item.firstBookingId === booking.id) &&
      booking.programSelection?.months === program.priceSnapshot.months &&
      booking.programSelection.sessionsPerWeek === program.priceSnapshot.sessionsPerWeek);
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

  beginEdit(program: PendingCustomerProgram): void {
    if (!program.contractDraft) return;
    this.editingProgramId.set(program.id);
    this.editForm.setValue({
      startDate: program.contractDraft.startDate,
      months: program.priceSnapshot.months,
      sessionsPerWeek: program.priceSnapshot.sessionsPerWeek,
      discount: program.priceSnapshot.discountBasisPoints / 100,
    });
  }

  async saveProgramEdit(program: PendingCustomerProgram): Promise<void> {
    const discountBasisPoints = Math.round(this.editDiscount.value * 100);
    if (this.saving() || !this.loaded() || !program.contractId ||
        !programEndDate(this.editStart.value, this.editMonths.value) ||
        !isValidProgramSelection(this.editMonths.value, this.editSessions.value) ||
        !Number.isFinite(this.editDiscount.value) || discountBasisPoints < 0 || discountBasisPoints > 10000 ||
        Math.abs(this.editDiscount.value * 100 - discountBasisPoints) > 0.000001) {
      this.error.set('Vælg en gyldig startdato, varighed, antal træninger og rabat.');
      return;
    }
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    let saved = false;
    try {
      await this.admin.reviseProgramDraft({
        trainingProgramId: program.id, contractId: program.contractId, startDate: this.editStart.value,
        months: this.editMonths.value, sessionsPerWeek: this.editSessions.value, discountBasisPoints,
      });
      this.editingProgramId.set('');
      this.success.set('Ændringerne er gemt i en ny kladde, som skal godkendes.');
      saved = true;
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Forløbet kunne ikke ændres');
    } finally {
      this.saving.set(false);
    }
    if (saved) await this.load();
  }

  async approveProgram(program: PendingCustomerProgram): Promise<void> {
    if (this.saving() || !this.loaded() || !program.contractId) return;
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    try {
      await this.admin.approveProgramDraft(program.id, program.contractId);
      this.programs.update((items) => items.map((item) =>
        item.id === program.id ? { ...item, approvedContractId: program.contractId } : item));
      this.success.set('Kladden er godkendt. Forløbet er endnu ikke aktiveret.');
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Kladden kunne ikke godkendes');
    } finally {
      this.saving.set(false);
    }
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
      this.assessmentChoices.set({});
      this.loaded.set(true);
    } catch (error) {
      this.loaded.set(false);
      this.error.set(error instanceof Error ? error.message : 'Priskladder og forløb kunne ikke hentes');
    } finally {
      this.loading.set(false);
    }
  }

  selectTestHealthAssessment(programId: string, outcome: TestHealthAssessmentOutcome): void {
    this.assessmentChoices.update((choices) => ({ ...choices, [programId]: outcome }));
  }

  async saveTestHealthAssessment(program: PendingCustomerProgram): Promise<void> {
    const outcome = this.assessmentChoices()[program.id];
    if (this.saving() || this.loading() || !this.loaded() || !outcome ||
        !program.testHealthConsentRevision ||
        (program.testHealthConsentStatus !== 'test_declined' && program.testHealthConsentStatus !== 'test_revoked')) {
      return;
    }
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    let saved = false;
    try {
      await this.admin.assessTestHealthConsent(program.id, program.testHealthConsentRevision, outcome);
      this.assessmentChoices.update((choices) => ({ ...choices, [program.id]: undefined }));
      this.success.set('Testvurderingen er gemt. Forløbet er stadig afventende.');
      saved = true;
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Testvurderingen kunne ikke gemmes');
    } finally {
      this.saving.set(false);
    }
    if (saved) await this.load();
  }

  async reviewBookingChange(program: PendingCustomerProgram): Promise<void> {
    if (this.saving() || !this.loaded() || !program.bookingReviewRequired) return;
    const note = window.prompt('Notat til den administrative gennemgang');
    if (!note?.trim()) return;
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    try {
      const review = await this.admin.reviewPendingProgramBooking(program.id, note.trim());
      this.programs.update((programs) => programs.map((item) =>
        item.id === program.id ? {
          ...item,
          bookingReviewRequired: review.bookingReviewRequired,
          bookingReview: review.bookingReview,
          approvedContractId: undefined,
        } : item));
      this.success.set('Bookingændringen er markeret som gennemgået. Forløbet er stadig afventende.');
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Bookingændringen kunne ikke gennemgås');
    } finally {
      this.saving.set(false);
    }
  }

  async replaceCancelledBooking(): Promise<void> {
    if (this.saving() || !this.loaded() || this.loading()) return;
    const program = this.selectedReplacementProgram();
    const booking = this.replacementBookings().find((item) => item.id === this.replacementBookingId.value);
    if (!program || !booking) {
      this.error.set('Vælg en aflyst første booking og en ny, passende bekræftet booking.');
      return;
    }
    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    let replaced = false;
    try {
      const result = await this.admin.replaceCancelledProgramBooking(program.id, booking.id);
      this.programs.update((programs) => programs.map((item) =>
        item.id === program.id ? {
          ...item,
          firstBookingId: result.firstBookingId,
          linkedBookingStatus: booking.status === 'awaiting_guardian' ? 'awaiting_guardian' : 'confirmed',
          testGuardianPending: booking.testGuardianPending,
          testContractStatus: undefined,
          testMinorHealthChoices: undefined,
          bookingReviewRequired: true,
          bookingReview: result.bookingReview,
          approvedContractId: undefined,
          contractId: result.contractId,
          contractPreview: undefined,
        } : item));
      this.bookingFacade.updateBooking({ ...booking, trainingProgramId: program.id, contractId: result.contractId });
      this.replacementForm.reset({ programId: '', bookingId: '' });
      this.success.set(result.contractId
        ? 'Den nye booking og kontraktkladde er oprettet. Gennemgå bookingen og godkend den nye kladde.'
        : 'Den nye booking er knyttet. Gennemgå bookingen. Der findes ingen kontraktkladde for dette forløb.');
      replaced = true;
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Den aflyste booking kunne ikke erstattes');
    } finally {
      this.saving.set(false);
    }
    if (replaced) await this.load();
  }

  customerName(customerId: string): string {
    const profile = this.profiles().find((item) => item.uid === customerId);
    return profile ? `${profile.firstName} ${profile.lastName}` : customerId;
  }

}
