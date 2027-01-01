import {
  Component,
  ChangeDetectionStrategy,
  afterNextRender,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  OnDestroy,
  OnInit,
  signal,
  viewChild,
  WritableSignal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { UserProfile } from '@models/auth/interfaces';
import { DEFAULT_BLOCKED_DAYS } from '@models/booking/booking-availability';
import { BOOKING_TIME_OPTIONS } from '@models/booking/booking-time-options';
import { calculateProgramPrice, isValidProgramSelection, programEndDate } from '@models/booking/program-price';
import { BookedSlot, Booking, BookingDateBlock, Service, TimePeriod } from '@models/booking/interfaces';
import {
  isSpecialMeetingService,
  SPECIAL_MEETING_DESCRIPTION_MAX_LENGTH,
  withSpecialMeetingService,
} from '@models/booking/booking-service';
import { AuthFunctionsService } from '@modules/auth';
import { Subscription } from 'rxjs';
import { ToastService } from '../../core/services/toast/toast.service';
import { formatPriceOre } from '../../core/helpers/format-price';
import {
  BookingCreationResult,
  BookingCreationRequest,
  BookingFunctionsService,
} from '../services/booking-functions/booking-functions.service';
import { BookingFacade } from '../store/booking.facade';
import { ServicesFacade } from '../store/services.facade';
import { BookingHeaderComponent } from './booking-header/booking-header.component';
import { BookingScheduleStepComponent } from './booking-schedule-step/booking-schedule-step.component';
import { BookingServiceStepComponent } from './booking-service-step/booking-service-step.component';

type BookingStep = 'service' | 'schedule';

@Component({
  selector: 'app-booking',
  imports: [
    RouterModule,
    ReactiveFormsModule,
    BookingHeaderComponent,
    BookingServiceStepComponent,
    BookingScheduleStepComponent,
  ],
  templateUrl: './booking.component.html',
  styleUrl: './booking.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BookingComponent implements OnInit, OnDestroy {
  readonly formatOre = formatPriceOre;
  private subs: Subscription[] = [];
  private authFunctions = inject(AuthFunctionsService);
  private toast = inject(ToastService);
  private router = inject(Router);
  private bookingFunctions = inject(BookingFunctionsService);
  private bookingFacade = inject(BookingFacade);
  private servicesFacade = inject(ServicesFacade);
  private readonly injector = inject(Injector);
  private readonly stepForm = viewChild<ElementRef<HTMLFormElement>>('stepForm');

  private userProfile: UserProfile;

  private readonly profileEffect = effect(() => {
    this.userProfile = this.authFunctions.currentUserProfile();
  });

  currentStep = signal<BookingStep>('service');
  showButtonGroup = signal(false);
  selectedService = signal<Service | null>(null);

  dateControl = new FormControl<string>('', [Validators.required]);
  timeControl = new FormControl<string>('', [Validators.required]);
  serviceControl = new FormControl<string>('', [Validators.required]);
  priceControl = new FormControl<string>('');
  readonly bookingKindControl = new FormControl<'program' | 'single'>('program', { nonNullable: true });
  readonly programStartControl = new FormControl('', { nonNullable: true });
  private readonly bookingKind = toSignal(this.bookingKindControl.valueChanges, { initialValue: 'program' });
  private readonly programStart = toSignal(this.programStartControl.valueChanges, { initialValue: '' });
  readonly programMonthsControl = new FormControl<number>(1, { nonNullable: true, validators: [
    Validators.required, Validators.min(1), Validators.max(12),
  ] });
  readonly sessionsPerWeekControl = new FormControl<number>(1, { nonNullable: true, validators: [
    Validators.required, Validators.min(1), Validators.max(4),
  ] });
  private readonly programMonths = toSignal(this.programMonthsControl.valueChanges, { initialValue: 1 });
  private readonly sessionsPerWeek = toSignal(this.sessionsPerWeekControl.valueChanges, { initialValue: 1 });
  readonly programEstimate = computed(() => isValidProgramSelection(this.programMonths(), this.sessionsPerWeek())
    ? calculateProgramPrice(this.programMonths(), this.sessionsPerWeek(), 0) : null);
  readonly showProgramSelection = computed(() => {
    const service = this.selectedService();
    return !!service && !isSpecialMeetingService(service.title) && this.bookingKind() === 'program';
  });
  readonly isSingleTraining = computed(() => {
    const service = this.selectedService();
    return !!service && !isSpecialMeetingService(service.title) && this.bookingKind() === 'single';
  });
  readonly programEnd = computed(() => programEndDate(this.programStart(), this.programMonths()));
  serviceDescriptionControl = new FormControl<string | null>('', [
    Validators.maxLength(SPECIAL_MEETING_DESCRIPTION_MAX_LENGTH),
  ]);

  formGroup = new FormGroup({
    date: this.dateControl,
    time: this.timeControl,
    service: this.serviceControl,
    pris: this.priceControl,
    serviceDescription: this.serviceDescriptionControl,
    programMonths: this.programMonthsControl,
    sessionsPerWeek: this.sessionsPerWeekControl,
  });

  hourOptions = signal<string[]>(BOOKING_TIME_OPTIONS);
  readonly selectableHourOptions = computed(() => {
    const service = this.selectedService();
    if (!service || isSpecialMeetingService(service.title) || this.bookingKind() !== 'single') {
      return this.hourOptions();
    }
    return this.hourOptions().filter((option) => {
      const [start, end] = option.split(' - ');
      if (!start || !end) return false;
      const [startHour, startMinute] = start.split(':').map(Number);
      const [endHour, endMinute] = end.split(':').map(Number);
      return endHour * 60 + endMinute - startHour * 60 - startMinute === 60;
    });
  });
  blockedDays = signal<number[]>(DEFAULT_BLOCKED_DAYS);
  bookedSlots = signal<BookedSlot[]>([]);
  dateBlocks = signal<BookingDateBlock[]>([]);

  serviceFormComponents: WritableSignal<Service[]> = signal([]);
  servicesLoading = signal(false);
  servicesError = signal('');
  scheduleLoading = signal(false);
  scheduleError = signal('');
  isBooking = signal(false);
  confirmedBooking = signal<Booking | null>(null);
  bookingOutcomeUnknown = signal(false);
  navigationError = signal('');
  private readonly confirmationHeading = viewChild<ElementRef<HTMLHeadingElement>>('confirmationHeading');
  private readonly unknownOutcomeHeading = viewChild<ElementRef<HTMLHeadingElement>>('unknownOutcomeHeading');
  private readonly focusConfirmation = effect(() => {
    this.confirmationHeading()?.nativeElement.focus();
    this.unknownOutcomeHeading()?.nativeElement.focus();
  });

  async ngOnInit(): Promise<void> {
    this.scrollToTop();

    this.subs.push(
      this.servicesFacade.getServices().subscribe((services) => {
        this.serviceFormComponents.set(withSpecialMeetingService(services));
      }),
    );

    this.subs.push(
      this.servicesFacade.isLoadingServices().subscribe((loading) => {
        this.servicesLoading.set(loading);
      }),
    );

    this.subs.push(
      this.servicesFacade.getLoadingServicesError().subscribe((error) => {
        this.servicesError.set(error || '');
      }),
    );

    await this.loadSchedule();
  }

  async loadSchedule(): Promise<void> {
    if (this.scheduleLoading()) {
      return;
    }

    this.scheduleLoading.set(true);
    this.scheduleError.set('');

    try {
      const [availability, bookedSlots] = await Promise.all([
        this.bookingFunctions.getBookingAvailability(),
        this.bookingFunctions.getBookedSlots(),
      ]);
      this.hourOptions.set(
        availability.timePeriods.map(
          (period) =>
            `${this.formatTime(Number(period.start.hour), Number(period.start.minute))} - ${this.formatTime(
              Number(period.end.hour),
              Number(period.end.minute),
            )}`,
        ),
      );
      this.blockedDays.set(availability.blockedDays);
      this.dateBlocks.set(availability.dateBlocks ?? []);
      this.bookedSlots.set(bookedSlots);
    } catch {
      this.scheduleError.set('Bookingstiderne kunne ikke hentes. Prøv igen.');
    } finally {
      this.scheduleLoading.set(false);
    }
  }

  onSubmit(event: SubmitEvent) {
    event.preventDefault();

    if (this.isBooking() || this.confirmedBooking() || this.bookingOutcomeUnknown()) {
      return;
    }

    if (this.currentStep() === 'service') {
      this.goToSchedule();
      return;
    }

    if (this.scheduleLoading() || this.scheduleError()) {
      this.toast.open('Bookingstiderne skal hentes, før du kan booke.', 'error');
      return;
    }

    if (this.showProgramSelection() && !this.programEstimate()) {
      this.toast.open('Vælg 1–12 måneder og 1–4 træninger pr. uge.', 'error');
      return;
    }
    if (this.showProgramSelection()) {
      const endDate = programEndDate(this.programStartControl.value, this.programMonthsControl.value);
      if (!endDate || !this.dateControl.value || this.dateControl.value < this.programStartControl.value ||
          this.dateControl.value > endDate) {
        this.toast.open('Første booking skal ligge inden for forløbets periode.', 'error');
        return;
      }
    }

    if (this.formGroup.invalid) {
      this.formGroup.markAllAsTouched();
      this.toast.open(
        isSpecialMeetingService(this.serviceControl.value ?? '') &&
          this.serviceDescriptionControl.invalid
          ? this.serviceDescriptionControl.hasError('maxlength')
            ? `Beskrivelsen må højst være ${SPECIAL_MEETING_DESCRIPTION_MAX_LENGTH} tegn.`
            : 'Beskriv venligst, hvad du ønsker og har brug for.'
          : 'Vælg en service, dato og tid.',
        'error',
      );
      return;
    }

    if (!this.userProfile?.email) {
      this.toast.open('Du skal være logget ind med en gyldig email for at booke.', 'error');
      return;
    }

    const startAndEndTime = this.timeControl.value.split(' - ');
    const startTime = startAndEndTime[0].split(':');
    const endTime = startAndEndTime[1].split(':');

    const formattedStartTime = this.formatTime(+startTime[0], +startTime[1]).split(':');
    const formattedEndTime = this.formatTime(+endTime[0], +endTime[1]).split(':');

    const timePeriod: TimePeriod = {
      start: {
        hour: formattedStartTime[0],
        minute: formattedStartTime[1],
      },
      end: {
        hour: formattedEndTime[0],
        minute: formattedEndTime[1],
      },
    };

    const newBooking: BookingCreationRequest = {
      uid: this.userProfile.uid,
      firstName: this.userProfile.firstName,
      lastName: this.userProfile.lastName,
      email: this.userProfile.email,
      phoneNumber: this.userProfile.phoneNumber,
      date: this.dateControl.value,
      timePeriod: timePeriod,
      service: this.serviceControl.value,
      serviceDescription: isSpecialMeetingService(this.serviceControl.value)
        ? this.serviceDescriptionControl.value?.trim()
        : undefined,
    };
    const service = this.selectedService();
    const estimate = this.programEstimate();
    if (service && this.showProgramSelection() && estimate) {
      newBooking.serviceId = service.id;
      newBooking.programSelection = {
        months: estimate.months,
        sessionsPerWeek: estimate.sessionsPerWeek,
      };
      newBooking.bookingKind = 'program';
      newBooking.programStartDate = this.programStartControl.value;
      newBooking.expectedPriceOre = estimate.totalPriceOre;
    } else if (service && !isSpecialMeetingService(service.title)) {
      newBooking.serviceId = service.id;
      newBooking.bookingKind = 'single';
      newBooking.expectedPriceOre = 50000;
    }

    this.isBooking.set(true);
    let reservationId: string | null = null;
    this.bookingFunctions
      .reserveBookingSlot(newBooking.date, newBooking.timePeriod)
      .then(async (reservation) => {
        reservationId = reservation.id;
        return this.bookingFunctions.newBooking({
          ...newBooking,
          reservationId: reservation.id,
        });
      })
      .then((booking) => this.showBookingConfirmation(booking), async (error: unknown) => {
        if (reservationId) {
          try {
            await this.bookingFunctions.releaseBookingReservation(reservationId);
          } catch (releaseError) {
            console.error('Reservationen kunne ikke frigives', releaseError);
            try {
              const bookings = await this.bookingFunctions.getBookings();
              const saved = bookings.find((item) =>
                item.reservationId === reservationId &&
                (item.status === 'confirmed' || (item.status === 'awaiting_guardian' && item.testGuardianPending)));
              if (saved) {
                this.showBookingConfirmation({
                  ...saved,
                  notificationWarning: 'Din booking er registreret. Kontrollér dens status i din konto.',
                });
                return;
              }
            } catch (lookupError) {
              console.error('Bookingstatus kunne ikke hentes', lookupError);
            }
            this.bookingOutcomeUnknown.set(true);
            this.toast.open('Bookingens status er ukendt. Kontrollér din konto, før du prøver igen.', 'warning');
            return;
          }
        }
        this.toast.open(error instanceof Error && error.message ? error.message : 'Bookingen kunne ikke gennemføres. Prøv igen.', 'error');
      })
      .finally(() => {
        this.isBooking.set(false);
      });
  }

  private showBookingConfirmation(booking: BookingCreationResult): void {
    this.confirmedBooking.set(booking);
    this.bookingFacade.newBooking(booking);
    if (booking.notificationWarning) {
      this.toast.open(booking.notificationWarning, 'warning');
    } else {
      this.toast.open('Din booking er registreret', 'success');
    }
    void this.openConfirmation(booking.id);
  }

  private async openConfirmation(id: string): Promise<void> {
    try {
      if (await this.router.navigate(['/booking/confirmation', id])) {
        return;
      }
    } catch (error) {
      console.error('Bekræftelsessiden kunne ikke åbnes', error);
    }
    this.navigationError.set('Bekræftelsessiden kunne ikke åbnes. Se din booking via din konto.');
  }

  formatTime(hour: number, minute: number): string {
    return `${(hour + '').padStart(2, '0')}:${(minute + '').padStart(2, '0')}`;
  }

  scrollToTop() {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  onServiceSelected(service: Service): void {
    this.selectedService.set(service);
    const isSpecialMeeting = isSpecialMeetingService(service.title);
    if (isSpecialMeeting) {
      this.programMonthsControl.setValue(1);
      this.sessionsPerWeekControl.setValue(1);
    }
    this.serviceDescriptionControl.setValidators(
      isSpecialMeeting
        ? [
            Validators.required,
            Validators.pattern(/\S/),
            Validators.maxLength(SPECIAL_MEETING_DESCRIPTION_MAX_LENGTH),
          ]
        : [Validators.maxLength(SPECIAL_MEETING_DESCRIPTION_MAX_LENGTH)],
    );
    if (!isSpecialMeeting) {
      this.serviceDescriptionControl.reset('');
    }
    this.serviceDescriptionControl.updateValueAndValidity({ emitEvent: false });

    if (service.title === 'Personligt Coachingforløb') {
      this.serviceControl.setValue(service.title + ' - ' + service.time);
    } else {
      this.serviceControl.setValue(service.title);
    }
  }

  goToService(): void {
    this.currentStep.set('service');
    this.showButtonGroup.set(false);
    this.focusStep();
  }

  goToSchedule(): void {
    if (!this.serviceControl.valid) {
      this.toast.open('Vælg en service', 'error');
      return;
    }

    if (this.showProgramSelection() && !this.programEstimate()) {
      this.toast.open('Vælg 1–12 måneder og 1–4 træninger pr. uge.', 'error');
      return;
    }
    if (this.showProgramSelection() && !programEndDate(this.programStartControl.value, this.programMonthsControl.value)) {
      this.programStartControl.markAsTouched();
      this.toast.open('Vælg en gyldig startdato for forløbet.', 'error');
      return;
    }
    if (this.serviceDescriptionControl.invalid) {
      this.serviceDescriptionControl.markAsTouched();
      this.toast.open('Udfyld beskrivelsen, før du fortsætter.', 'error');
      return;
    }

    this.currentStep.set('schedule');
    this.showButtonGroup.set(true);
    this.focusStep();
  }

  private focusStep(): void {
    afterNextRender(() => this.stepForm()?.nativeElement.focus(), { injector: this.injector });
  }

  ngOnDestroy(): void {
    this.subs.forEach((sub) => {
      sub.unsubscribe();
    });
  }
}
