import {
  Component,
  computed,
  effect,
  inject,
  OnDestroy,
  OnInit,
  signal,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { UserProfile } from '@models/auth/interfaces';
import { BOOKING_TIME_OPTIONS, formatTimePeriodOption } from '@models/booking/booking-time-options';
import {
  Booking,
} from '@models/booking/interfaces';
import { AuthFunctionsService } from '@modules/auth';
import { Subscription } from 'rxjs';
import { BookingFacade, BookingFunctionsService } from '../booking';
import moment from '../core/helpers/date-time';
import { ToastService } from '../core/services/toast/toast.service';
import { ProgressPhotosComponent } from './progress-photos/progress-photos.component';

export interface BookingRescheduleSelection {
  date: string;
  time: string;
}

@Component({
  selector: 'app-account-management',
  imports: [ReactiveFormsModule, RouterModule, ProgressPhotosComponent],
  templateUrl: './account-management.component.html',
  styleUrl: './account-management.component.scss',
})
export class AccountManagementComponent implements OnInit, OnDestroy {
  public readonly rescheduleTimeOptions = signal<string[]>(BOOKING_TIME_OPTIONS);
  readonly isSavingProfile = signal(false);
  readonly pendingBookingRequests = signal<Record<string, 'reschedule' | 'cancel'>>({});

  private bookingsSubscription?: Subscription;
  private midnightTimer?: ReturnType<typeof setTimeout>;

  private authFunctions = inject(AuthFunctionsService);
  private readonly document = inject(DOCUMENT);
  private toast = inject(ToastService);
  private bookingFunctions = inject(BookingFunctionsService);
  private bookingFacade = inject(BookingFacade);

  private readonly allBookings = signal<Booking[]>([]);
  private readonly today = signal(moment().format('YYYY-MM-DD'));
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

  private createDefaultRescheduleSelection(): BookingRescheduleSelection {
    return {
      date: moment().format('YYYY-MM-DD'),
      time: this.rescheduleTimeOptions()[0] ?? '',
    };
  }

  private formatBookingTimeOption(booking: Booking): string {
    return formatTimePeriodOption(booking.timePeriod);
  }

  public getRescheduleSelection(booking: Booking): BookingRescheduleSelection {
    const bookingKey = String(booking.id);
    const existingSelection = this.rescheduleSelections()[bookingKey];

    if (existingSelection) {
      return existingSelection;
    }

    const selectedDate = moment(booking.date).isValid()
      ? moment(booking.date).format('YYYY-MM-DD')
      : this.createDefaultRescheduleSelection().date;

    const bookingTimeOption = this.formatBookingTimeOption(booking);
    const selectedTime = this.rescheduleTimeOptions().includes(bookingTimeOption)
      ? bookingTimeOption
      : this.createDefaultRescheduleSelection().time;

    return {
      date: selectedDate,
      time: selectedTime,
    };
  }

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
      },
    });
  }

  public async sendRescheduleMail(booking: Booking): Promise<void> {
    if (this.pendingBookingRequests()[booking.id]) {
      return;
    }
    const selection = this.getRescheduleSelection(booking);

    if (!selection.date || !selection.time) {
      this.toast.open('Vælg en ny dato og tid først', 'error');
      return;
    }

    this.pendingBookingRequests.update((requests) => ({ ...requests, [booking.id]: 'reschedule' }));
    try {
      const result = await this.bookingFunctions.rescheduleBooking(
        booking.id,
        selection.date,
        selection.time,
      );
      this.allBookings.update((bookings) =>
        bookings.map((item) => item.id === booking.id
          ? { ...item, date: result.date, timePeriod: result.timePeriod, status: 'confirmed' }
          : item),
      );
      this.toast.open(
        result.feeOre > 0
          ? `Bookingen er ombooket. Der er registreret et gebyr på ${(result.feeOre / 100).toLocaleString('da-DK')} kr.`
          : 'Bookingen er ombooket',
        'success',
      );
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
    try {
      const availability = await this.bookingFunctions.getBookingAvailability();
      this.rescheduleTimeOptions.set(availability.timePeriods.map(formatTimePeriodOption));
    } catch {
      this.toast.open('Bookingstiderne kunne ikke hentes. Standardtider vises.', 'warning');
    }

    const initialProfile = this.authFunctions.currentUserProfile();

    if (initialProfile?.uid) {
      this.applyProfile(initialProfile);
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
