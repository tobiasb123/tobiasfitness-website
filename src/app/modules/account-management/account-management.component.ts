import {
  Component,
  computed,
  effect,
  inject,
  OnDestroy,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { UserProfile } from '@models/auth/interfaces';
import { isDateBlocked, periodsOverlap } from '@models/booking/booking-availability';
import { formatTimePeriodOption } from '@models/booking/booking-time-options';
import {
  BookedSlot,
  Booking,
  BookingAvailability,
} from '@models/booking/interfaces';
import { AuthFunctionsService } from '@modules/auth';
import { Subscription } from 'rxjs';
import { BookingFacade, BookingFunctionsService } from '../booking';
import moment from '../core/helpers/date-time';
import { ToastService } from '../core/services/toast/toast.service';
import { ProgressPhotosComponent } from './progress-photos/progress-photos.component';
import { RescheduleCalendarComponent } from './reschedule-calendar/reschedule-calendar.component';
import { CustomerProgramsComponent } from './customer-programs/customer-programs.component';
import { bookingStatusLabel } from '../core/helpers/booking-status';
import { environment } from '../../../environments';

export interface BookingRescheduleSelection {
  date: string;
  time: string;
}

interface FeeRecord {
  id: string;
  bookingId: string;
  type: 'cancellation' | 'no_show';
  amountOre: number;
  reason: string;
  status: 'pending' | 'attached' | 'paid' | 'waived' | 'cancelled';
  nextPaymentId?: string;
  createdAt: string;
}

interface PaymentRecord {
  id: string;
  period: string;
  baseAmountOre: number;
  feeAmountOre: number;
  adjustmentOre: number;
  totalAmountOre: number;
  paidAmountOre: number;
  status: 'pending' | 'partially_paid' | 'paid' | 'overdue' | 'cancelled' | 'refunded';
}

@Component({
  selector: 'app-account-management',
  imports: [ReactiveFormsModule, RouterModule, ProgressPhotosComponent, RescheduleCalendarComponent, CustomerProgramsComponent],
  templateUrl: './account-management.component.html',
  styleUrl: './account-management.component.scss',
})
export class AccountManagementComponent implements OnInit, OnDestroy {
  readonly bookingStatusLabel = bookingStatusLabel;
  readonly guardianTestChoicesAvailable = environment.type === 'developmentFunc';
  readonly rescheduleAvailability = signal<BookingAvailability | null>(null);
  readonly rescheduleBookedSlots = signal<BookedSlot[]>([]);
  private readonly bookedSlotsByDate = computed(() => {
    const dates = new Map<string, BookedSlot[]>();
    for (const slot of this.rescheduleBookedSlots()) {
      const slots = dates.get(slot.date) ?? [];
      slots.push(slot);
      dates.set(slot.date, slots);
    }
    return dates;
  });
  readonly rescheduleScheduleLoading = signal(false);
  readonly rescheduleScheduleError = signal('');
  readonly fees = signal<FeeRecord[]>([]);
  readonly payments = signal<PaymentRecord[]>([]);
  readonly feesLoading = signal(false);
  readonly feesError = signal('');
  readonly isSavingProfile = signal(false);
  readonly pendingBookingRequests = signal<Record<string, 'reschedule' | 'cancel'>>({});
  readonly hasPendingBookingRequests = computed(() => Object.keys(this.pendingBookingRequests()).length > 0);

  private bookingsSubscription?: Subscription;
  private midnightTimer?: ReturnType<typeof setTimeout>;

  private authFunctions = inject(AuthFunctionsService);
  private readonly document = inject(DOCUMENT);
  private toast = inject(ToastService);
  private bookingFunctions = inject(BookingFunctionsService);
  private bookingFacade = inject(BookingFacade);
  private readonly customerPrograms = viewChild(CustomerProgramsComponent);

  readonly currentCustomerUid = computed(() => this.authFunctions.currentUserProfile()?.uid ?? '');
  private readonly allBookings = signal<Booking[]>([]);
  private readonly today = signal(moment().format('YYYY-MM-DD'));
  readonly minimumRescheduleDate = computed(() =>
    moment(this.today(), 'YYYY-MM-DD', true).add(2, 'days').format('YYYY-MM-DD'));
  private readonly refreshToday = () => this.scheduleTodayUpdate();
  public readonly bookings = computed(() => {
    const uid = this.authFunctions.currentUserProfile()?.uid;
    const today = this.today();
    return uid
      ? this.allBookings()
          .filter(
            (booking) =>
              booking.uid === uid &&
              moment(booking.date, 'YYYY-MM-DD', true).isValid() &&
              booking.date >= today &&
              booking.status !== 'cancelled',
          )
          .sort((a, b) => a.date.localeCompare(b.date))
      : [];
  });
  public readonly previousBookings = computed(() =>
    this.allBookings().filter((booking) =>
      booking.uid === this.authFunctions.currentUserProfile()?.uid
      && moment(booking.date, 'YYYY-MM-DD', true).isValid()
      && booking.date < this.today()
      && booking.status !== 'cancelled',
    ).sort((a, b) => b.date.localeCompare(a.date)),
  );
  public readonly cancelledBookings = computed(() =>
    this.allBookings().filter((booking) =>
      booking.uid === this.authFunctions.currentUserProfile()?.uid
      && booking.status === 'cancelled',
    ).sort((a, b) => b.date.localeCompare(a.date)),
  );
  public readonly pendingBookings = computed(() =>
    this.allBookings().filter((booking) =>
      booking.uid === this.authFunctions.currentUserProfile()?.uid
      && ['pending', 'awaiting_contract', 'awaiting_guardian'].includes(
        booking.status ?? 'confirmed',
      ),
    ),
  );
  public readonly isOwner = computed(() => !!this.authFunctions.currentUserProfile()?.admin);
  public rescheduleSelections = signal<Record<string, BookingRescheduleSelection>>({});

  private readonly profileEffect = effect(() => {
    const profile = this.authFunctions.currentUserProfile();

    if (profile?.uid) {
      this.applyProfile(profile);
    }
  });

  firstNameControl = new FormControl<string>('', [Validators.required]);
  lastNameControl = new FormControl<string>('', [Validators.required]);
  dateOfBirthControl = new FormControl<string>('', [
    Validators.required,
    Validators.pattern(/^\d{4}-\d{2}-\d{2}$/),
  ]);
  emailControl = new FormControl<string>('', [Validators.required, Validators.email]);
  phonenumberControl = new FormControl<string>('');
  addressControl = new FormControl<string>('', [Validators.required]);
  postalCodeControl = new FormControl<number>(null, [Validators.required]);
  cityControl = new FormControl<string>('', [Validators.required]);

  formGroup = new FormGroup({
    firstName: this.firstNameControl,
    lastName: this.lastNameControl,
    dateOfBirth: this.dateOfBirthControl,
    email: this.emailControl,
    phonenumber: this.phonenumberControl,
    address: this.addressControl,
    postalCode: this.postalCodeControl,
    city: this.cityControl,
  });

  private loadBookings(): void {
    if (!this.bookingsSubscription) {
      this.bookingsSubscription = this.bookingFacade
        .getBookings()
        .subscribe((bookings) => this.allBookings.set(bookings));
    }
  }

  public formatBookingDate(date: string): string {
    return moment(date).isValid() ? moment(date).format('DD-MM-YYYY') : date;
  }

  public getRescheduleSelection(booking: Booking): BookingRescheduleSelection {
    return this.rescheduleSelections()[booking.id] ?? { date: '', time: '' };
  }

  public getAvailableRescheduleTimes(date: string): string[] {
    const availability = this.rescheduleAvailability();
    const selectedDate = moment(date, 'YYYY-MM-DD', true);
    if (!availability || !selectedDate.isValid() || date < this.minimumRescheduleDate() ||
        availability.blockedDays.includes(selectedDate.day())) {
      return [];
    }
    const bookedSlots = this.bookedSlotsByDate().get(date) ?? [];
    return availability.timePeriods.filter((period) =>
      !isDateBlocked(date, period, availability.dateBlocks ?? []) &&
      !bookedSlots.some((slot) => periodsOverlap(period, slot.timePeriod)),
    ).map(formatTimePeriodOption);
  }

  readonly isRescheduleDateAvailable = (date: string): boolean =>
    this.getAvailableRescheduleTimes(date).length > 0;

  public updateRescheduleSelection(
    booking: Booking,
    field: keyof BookingRescheduleSelection,
    value: string,
  ): void {
    const bookingId = booking.id;
    const bookingKey = String(bookingId);
    const currentSelections = this.rescheduleSelections();

    this.rescheduleSelections.set({
      ...currentSelections,
      [bookingKey]: {
        ...(currentSelections[bookingKey] ?? this.getRescheduleSelection(booking)),
        [field]: value,
        ...(field === 'date' ? { time: '' } : {}),
      },
    });
  }

  public async sendRescheduleMail(booking: Booking): Promise<void> {
    if (this.pendingBookingRequests()[booking.id]) {
      return;
    }
    const selection = this.getRescheduleSelection(booking);

    if (this.rescheduleScheduleLoading() || this.rescheduleScheduleError() ||
        !this.getAvailableRescheduleTimes(selection.date).includes(selection.time)) {
      this.toast.open('Vælg en ledig dato og tid først', 'error');
      return;
    }

    this.pendingBookingRequests.update((requests) => ({ ...requests, [booking.id]: 'reschedule' }));
    try {
      const preview = await this.bookingFunctions.calculateCancellationFee(booking.id);
      const feeText = preview.feeOre > 0
        ? `Der beregnes et gebyr på ${(preview.feeOre / 100).toLocaleString('da-DK')} kr.`
        : 'Der beregnes ikke gebyr.';
      if (!confirm(
        `Bekræft ombooking?\n\n` +
        `Fra: ${this.formatBookingDate(preview.bookingDate)} ${formatTimePeriodOption(preview.bookingTimePeriod)}\n` +
        `Til: ${this.formatBookingDate(selection.date)} ${selection.time}\n\n${feeText}`,
      )) {
        return;
      }
      const result = await this.bookingFunctions.rescheduleBooking(
        booking.id,
        selection.date,
        selection.time,
        { date: preview.bookingDate, timePeriod: preview.bookingTimePeriod },
      );
      this.allBookings.update((bookings) =>
        bookings.map((item) => item.id === booking.id
          ? { ...item, date: result.date, timePeriod: result.timePeriod }
          : item),
      );
      if (result.notificationWarning) {
        this.toast.open(result.notificationWarning, 'warning');
      } else {
        this.toast.open(
          result.feeOre > 0
            ? `Bookingen er ombooket. Der er registreret et gebyr på ${(result.feeOre / 100).toLocaleString('da-DK')} kr.`
            : 'Bookingen er ombooket',
          'success',
        );
      }
      await this.loadRescheduleSchedule();
    } catch (error) {
      this.toast.open(error instanceof Error ? error.message : 'Bookingen kunne ikke ombookes', 'error');
    } finally {
      this.clearBookingRequest(booking.id);
    }
  }

  public async sendCancellationMail(booking: Booking): Promise<void> {
    if (this.pendingBookingRequests()[booking.id]) {
      return;
    }
    this.pendingBookingRequests.update((requests) => ({ ...requests, [booking.id]: 'cancel' }));
    try {
      const preview = await this.bookingFunctions.calculateCancellationFee(booking.id);
      const feeText = preview.feeOre > 0
        ? `Der beregnes et afbudsgebyr på ${(preview.feeOre / 100).toLocaleString('da-DK')} kr.`
        : 'Der beregnes ikke afbudsgebyr.';
      if (!confirm(`Bekræft aflysning?\n\n${feeText}`)) {
        return;
      }
      const result = await this.bookingFunctions.cancelBooking(
        booking.id,
        crypto.randomUUID(),
      );
      this.allBookings.update((bookings) =>
        bookings.map((item) => item.id === booking.id
          ? { ...item, status: 'cancelled', cancellationFeeOre: result.feeOre }
          : item),
      );
      this.toast.open('Din booking er aflyst', 'success');
      void this.customerPrograms()?.load();
    } catch (error) {
      this.toast.open(error instanceof Error ? error.message : 'Bookingen kunne ikke aflyses', 'error');
    } finally {
      this.clearBookingRequest(booking.id);
    }
  }

  private clearBookingRequest(id: string): void {
    this.pendingBookingRequests.update((requests) => {
      const updated = { ...requests };
      delete updated[id];
      return updated;
    });
  }

  async ngOnInit(): Promise<void> {
    this.scheduleTodayUpdate();
    this.document.addEventListener('visibilitychange', this.refreshToday);
    await this.loadRescheduleSchedule();
    await this.loadFees();

    const initialProfile = this.authFunctions.currentUserProfile();

    if (initialProfile?.uid) {
      this.applyProfile(initialProfile);
    }
  }

  async loadFees(): Promise<void> {
    if (this.feesLoading()) return;
    this.feesLoading.set(true);
    this.feesError.set('');
    try {
      const [fees, payments] = await Promise.all([
        this.bookingFunctions.getMyFees(),
        this.bookingFunctions.getMyPayments(),
      ]);
      this.fees.set(fees as unknown as FeeRecord[]);
      this.payments.set(payments as unknown as PaymentRecord[]);
    } catch (error) {
      this.feesError.set(error instanceof Error ? error.message : 'Gebyrer og betalinger kunne ikke hentes');
    } finally {
      this.feesLoading.set(false);
    }
  }

  formatOre(amountOre: number): string {
    return (amountOre / 100).toLocaleString('da-DK', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  formatFeeStatus(status: string): string {
    const labels: Record<string, string> = {
      pending: 'Afventer', attached: 'Knyttet til betaling', paid: 'Betalt',
      waived: 'Frafaldet', cancelled: 'Annulleret',
    };
    return labels[status] ?? status;
  }

  formatPaymentStatus(status: string): string {
    const labels: Record<string, string> = {
      pending: 'Afventer', partially_paid: 'Delvist betalt', paid: 'Betalt',
      overdue: 'Forfalden', cancelled: 'Annulleret', refunded: 'Refunderet',
    };
    return labels[status] ?? status;
  }

  async loadRescheduleSchedule(): Promise<void> {
    if (this.rescheduleScheduleLoading()) {
      return;
    }
    this.rescheduleScheduleLoading.set(true);
    this.rescheduleScheduleError.set('');
    try {
      const [availability, bookedSlots] = await Promise.all([
        this.bookingFunctions.getBookingAvailability(),
        this.bookingFunctions.getBookedSlots(),
      ]);
      this.rescheduleAvailability.set(availability);
      this.rescheduleBookedSlots.set(bookedSlots);
      this.rescheduleSelections.update((selections) =>
        Object.fromEntries(Object.entries(selections).map(([id, selection]) => [
          id,
          this.getAvailableRescheduleTimes(selection.date).includes(selection.time)
            ? selection
            : { ...selection, time: '' },
        ])),
      );
    } catch {
      this.rescheduleAvailability.set(null);
      this.rescheduleBookedSlots.set([]);
      this.rescheduleScheduleError.set('Ledige tider kunne ikke hentes. Prøv igen.');
    } finally {
      this.rescheduleScheduleLoading.set(false);
    }
  }

  private scheduleTodayUpdate(): void {
    clearTimeout(this.midnightTimer);
    const now = moment();
    this.today.set(now.format('YYYY-MM-DD'));
    const nextMidnight = now.clone().add(1, 'day').startOf('day');
    this.midnightTimer = setTimeout(this.refreshToday, nextMidnight.diff(now));
  }

  private applyProfile(profile: UserProfile | undefined): void {
    if (!profile?.uid) {
      return;
    }

    this.loadBookings();

    const address = profile.address;

    this.firstNameControl.setValue(profile.firstName ?? '');
    this.lastNameControl.setValue(profile.lastName ?? '');
    this.dateOfBirthControl.setValue(profile.dateOfBirth ?? '');
    this.emailControl.setValue(profile.email ?? '');
    this.phonenumberControl.setValue(profile.phoneNumber ?? '');
    this.addressControl.setValue(address?.street ?? '');
    this.postalCodeControl.setValue(address?.postalCode ?? null);
    this.cityControl.setValue(address?.city ?? '');
  }

  async onSubmit(): Promise<void> {
    if (this.isSavingProfile()) {
      return;
    }
    const address = {
      street: this.addressControl.value ?? '',
      postalCode: this.postalCodeControl.value ?? null,
      city: this.cityControl.value ?? '',
    };

    const newData: Partial<UserProfile> = {
      firstName: this.firstNameControl.value ?? '',
      lastName: this.lastNameControl.value ?? '',
      dateOfBirth: this.dateOfBirthControl.value ?? '',
      email: this.emailControl.value ?? '',
      phoneNumber: this.phonenumberControl.value ?? '',
      address,
    };

    this.isSavingProfile.set(true);
    try {
      const data = await this.authFunctions.updateDetails(newData);
      const updatedProfile = data ?? {};

      this.authFunctions.currentUserProfile.set(updatedProfile as UserProfile);
      this.applyProfile(updatedProfile as UserProfile);

      this.toast.open('Bruger gemt', 'success');
    } catch {
      this.toast.open('Bruger kunne ikke gemmes', 'error');
    } finally {
      this.isSavingProfile.set(false);
    }
  }

  ngOnDestroy(): void {
    clearTimeout(this.midnightTimer);
    this.document.removeEventListener('visibilitychange', this.refreshToday);
    this.bookingsSubscription?.unsubscribe();
  }
}
