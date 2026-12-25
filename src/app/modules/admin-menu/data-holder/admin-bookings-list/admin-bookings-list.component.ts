import { formatPriceOre } from '../../../core/helpers/format-price';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { A11yModule } from '@angular/cdk/a11y';
import { ConnectedPosition, OverlayModule } from '@angular/cdk/overlay';
import { DomPortal, DomPortalOutlet } from '@angular/cdk/portal';
import { ScrollingModule } from '@angular/cdk/scrolling';
import { UserProfile } from '@models/auth/interfaces';
import { dateBlockMatches, periodsOverlap } from '@models/booking/booking-availability';
import { ADMIN_CALENDAR_BOOKING_DURATIONS } from '@models/booking/booking-time-options';
import { Booking, BookingAvailability, TimePeriod } from '@models/booking/interfaces';
import { BookingFacade } from '@modules/booking';
import moment from 'moment-timezone';
import { BookingFunctionsService } from '../../../booking/services/booking-functions/booking-functions.service';
import { ToastService } from '../../../core/services/toast/toast.service';
import { FIREBASE_FUNCTIONS_BASE_URL } from '../../../firebase/tokens/firebase-functions-base-url.token';
import { AdminFunctionsService } from '../../services/admin-functions.service';
import { BookingCreateDialogComponent } from './booking-create-dialog.component';

interface CalendarBooking {
  booking: Booking;
  top: number;
  height: number;
  lane: number;
  lanes: number;
}

interface PendingMove {
  booking: Booking;
  date: string;
  time: string;
}

const CALENDAR_START = 6 * 60;
const CALENDAR_END = 24 * 60;
const CALENDAR_MINUTES = CALENDAR_END - CALENDAR_START;
const SLOT_MINUTES = 30;
const PHONE_MAX_WIDTH = 600;
const SWIPE_MIN_DISTANCE = 50;
const SWIPE_DIRECTION_THRESHOLD = 8;

@Component({
  selector: 'app-admin-bookings-list',
  imports: [A11yModule, OverlayModule, ScrollingModule, BookingCreateDialogComponent],
  templateUrl: './admin-bookings-list.component.html',
  styleUrl: './admin-bookings-list.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminBookingsListComponent {
  readonly formatOre = formatPriceOre;
  private readonly adminFunctions = inject(AdminFunctionsService);
  private readonly bookingFacade = inject(BookingFacade);
  private readonly toast = inject(ToastService);
  private readonly bookingFunctions = inject(BookingFunctionsService);
  private readonly injector = inject(Injector);
  private readonly document = inject(DOCUMENT);
  private readonly calendar = viewChild.required<ElementRef<HTMLElement>>('calendar');
  private readonly calendarNavigation = viewChild<ElementRef<HTMLElement>>('calendarNavigation');
  private readonly informationContent = viewChild.required<ElementRef<HTMLElement>>('informationContent');
  private readonly fullscreenToggle = viewChild<ElementRef<HTMLButtonElement>>('fullscreenToggle');
  private readonly sizeControl = viewChild<ElementRef<HTMLButtonElement>>('sizeControl');
  private fullscreenOutlet: DomPortalOutlet | null = null;
  private readonly calendarTitle = viewChild<ElementRef<HTMLElement>>('calendarTitle');
  private readonly bookingDetails = viewChild<ElementRef<HTMLElement>>('bookingDetails');
  private readonly cancelTrigger = viewChild<ElementRef<HTMLButtonElement>>('cancelTrigger');
  private readonly confirmCancel = viewChild<ElementRef<HTMLButtonElement>>('confirmCancel');
  private readonly moveDialog = viewChild.required<ElementRef<HTMLDialogElement>>('moveDialog');
  private readonly dismissMoveButton = viewChild<ElementRef<HTMLButtonElement>>('dismissMoveButton');
  private readonly createDialog = viewChild.required(BookingCreateDialogComponent);
  private draggedId: string | null = null;
  private dragOrigin: HTMLElement | null = null;
  private bookingTrigger: HTMLElement | null = null;
  private createTrigger: HTMLButtonElement | null = null;
  private availabilityLoadVersion = 0;
  private swipeStart: {
    identifier: number;
    x: number;
    y: number;
    direction: 'pending' | 'horizontal' | 'vertical';
    informationHeight: number;
  } | null = null;

  readonly calendarFeedUrl = `${inject(FIREBASE_FUNCTIONS_BASE_URL)}/booking-getCalendarFeed/calendar.ics`;
  readonly bookings = input<Booking[]>([]);
  readonly allBookings = input<Booking[]>([]);
  readonly users = input<UserProfile[]>([]);
  readonly hasActiveSearch = input(false);
  readonly searchQuery = input('');
  readonly profileEditorOpen = input(false);
  readonly active = input(true);
  readonly searchChanged = output<string>();
  readonly bookingSelected = output<string>();
  readonly bookingOpened = output<string>();
  readonly weekStart = signal(this.monday(new Date()));
  readonly selectedDay = signal(new Date());
  readonly pickerMonth = signal(
    new Date(this.selectedDay().getFullYear(), this.selectedDay().getMonth(), 1),
  );
  readonly pickerWeekdays = ['ma', 'ti', 'on', 'to', 'fr', 'lø', 'sø'];
  readonly pickerMonthLabel = computed(() =>
    new Intl.DateTimeFormat('da-DK', { month: 'long', year: 'numeric' }).format(this.pickerMonth()),
  );
  readonly pickerDays = computed(() => {
    const month = this.pickerMonth();
    const firstOffset = (month.getDay() + 6) % 7;
    const start = this.weekStart();
    const weekStart = this.dateValue(start);
    const weekEnd = this.dateValue(new Date(
      start.getFullYear(), start.getMonth(), start.getDate() + 6,
    ));
    const selected = this.dateValue(this.selectedDay());
    return Array.from(
      { length: new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate() },
      (_, index) => {
        const date = new Date(month.getFullYear(), month.getMonth(), index + 1);
        const value = this.dateValue(date);
        return {
          date, value, day: index + 1, offset: index === 0 ? firstOffset : 0,
          label: new Intl.DateTimeFormat('da-DK', {
            weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
          }).format(date),
          inWeek: value >= weekStart && value <= weekEnd,
          selected: value === selected,
        };
      },
    );
  });
  readonly isDayView = signal(this.isPhoneViewport());
  readonly swipeDirection = signal<'next' | 'previous' | null>(null);
  readonly swipeOffset = signal(0);
  readonly swipeDragging = signal(false);
  readonly resizeReveal = signal<number | null>(null);
  readonly selectedId = signal<string | null>(null);
  readonly detailsOpen = signal(false);
  readonly isFullscreen = signal(false);
  readonly calendarExpanded = signal(false);
  readonly moveDate = signal('');
  readonly moveTime = signal('');
  readonly confirmingCancel = signal(false);
  readonly pendingMove = signal<PendingMove | null>(null);
  readonly createOpen = signal(false);
  readonly createDurations = signal<number[]>([]);
  readonly availability = signal<BookingAvailability | null>(null);
  readonly availabilityLoading = signal(true);
  readonly availabilityError = signal('');
  readonly isSaving = signal(false);
  readonly hours = Array.from({ length: 18 }, (_, hour) => `${String(hour + 6).padStart(2, '0')}:00`);
  readonly detailPositions: ConnectedPosition[] = [
    { originX: 'end', originY: 'top', overlayX: 'start', overlayY: 'top', offsetX: 8 },
    { originX: 'start', originY: 'top', overlayX: 'end', overlayY: 'top', offsetX: -8 },
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 8 },
    { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -8 },
  ];
  readonly phoneDetailPositions: ConnectedPosition[] = [
    { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'top' },
  ];
  readonly phoneDetailOrigin = { x: 0, y: 0 };
  readonly days = computed(() =>
    Array.from({ length: this.isDayView() ? 1 : 7 }, (_, index) => {
      const start = this.isDayView() ? this.selectedDay() : this.weekStart();
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
      const value = this.dateValue(date);
      return {
        value,
        label: new Intl.DateTimeFormat('da-DK', {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
        }).format(date),
        bookings: this.placeBookings(this.bookings().filter((booking) => booking.date === value)),
        blocks: this.calendarBlocks(value, date.getDay()),
        slots: Array.from({ length: CALENDAR_MINUTES / SLOT_MINUTES }, (_, slot) => {
          const minutes = CALENDAR_START + slot * SLOT_MINUTES;
          const time = this.formatTime(this.time(minutes));
          return {
            time,
            top: (slot * SLOT_MINUTES * 100) / CALENDAR_MINUTES,
            available: this.availableDurations(value, minutes).length > 0,
          };
        }),
      };
    }),
  );
  readonly weekLabel = computed(() => {
    const days = this.days();
    if (this.isDayView()) return `${days[0].label} ${this.selectedDay().getFullYear()}`;
    const start = this.weekStart();
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
    const startYear = start.getFullYear() === end.getFullYear() ? '' : ` ${start.getFullYear()}`;
    return `${days[0].label}${startYear} – ${days[6].label} ${end.getFullYear()}`;
  });
  readonly daysHaveBookings = computed(() => this.days().some((day) => day.bookings.length > 0));
  readonly hasEarlyBookings = computed(() =>
    this.days().some((day) =>
      day.bookings.some((item) => this.minutes(item.booking.timePeriod.start) < CALENDAR_START),
    ),
  );
  readonly selectedBooking = computed(
    () => this.bookings().find((booking) => booking.id === this.selectedId()) ?? null,
  );

  async loadAvailability(): Promise<void> {
    const version = ++this.availabilityLoadVersion;
    this.availabilityLoading.set(true);
    this.availabilityError.set('');
    this.availability.set(null);
    try {
      const availability = await this.bookingFunctions.getBookingAvailability();
      if (version !== this.availabilityLoadVersion) return;
      const durations = availability.timePeriods.map((period) =>
        this.minutes(period.end) - this.minutes(period.start),
      );
      if (durations.some((duration) => !Number.isInteger(duration) || duration <= 0)) {
        throw new Error('Bookingstiderne indeholder en ugyldig varighed.');
      }
      this.availability.set(availability);
    } catch (error) {
      if (version !== this.availabilityLoadVersion) return;
      this.availabilityError.set(
        error instanceof Error ? error.message : 'Bookingstiderne kunne ikke hentes.',
      );
    } finally {
      if (version === this.availabilityLoadVersion) this.availabilityLoading.set(false);
    }
  }

  constructor() {
    const destroyRef = inject(DestroyRef);
    const resize = () => this.updateCalendarView();
    this.document.defaultView?.addEventListener('resize', resize);
    destroyRef.onDestroy(() => {
      this.availabilityLoadVersion++;
      const fullscreenCalendar = this.fullscreenOutlet?.outletElement.firstElementChild;
      this.fullscreenOutlet?.dispose();
      fullscreenCalendar?.remove();
      this.document.defaultView?.removeEventListener('resize', resize);
    });
    effect(() => {
      if (this.active()) {
        untracked((): void => {
          void this.loadAvailability();
        });
      }
    });
  }

  toggleFullscreen(): void {
    if (this.isFullscreen()) {
      this.fullscreenOutlet?.dispose();
      this.fullscreenOutlet = null;
      this.isFullscreen.set(false);
      this.calendarExpanded.set(false);
      this.fullscreenToggle()?.nativeElement.focus();
      return;
    }

    const outlet = this.document.createElement('div');
    this.document.body.appendChild(outlet);
    this.fullscreenOutlet = new DomPortalOutlet(outlet);
    this.fullscreenOutlet.attach(new DomPortal(this.calendar()));
    this.isFullscreen.set(true);
    this.fullscreenToggle()?.nativeElement.focus();
  }

  toggleCalendarExpanded(): void {
    this.setCalendarExpanded(!this.calendarExpanded());
  }

  private setCalendarExpanded(expanded: boolean): void {
    if (expanded === this.calendarExpanded()) return;
    if (
      expanded &&
      this.calendarNavigation()?.nativeElement.contains(this.document.activeElement) &&
      this.document.activeElement !== this.fullscreenToggle()?.nativeElement
    ) {
      this.fullscreenToggle()?.nativeElement.focus();
    }
    this.calendarExpanded.set(expanded);
  }

  private updateCalendarView(): void {
    const isDayView = this.isPhoneViewport();
    if (isDayView !== this.isDayView()) {
      const restoreFocus = this.document.activeElement === this.sizeControl()?.nativeElement ||
        this.document.activeElement === this.fullscreenToggle()?.nativeElement ||
        !!this.document.activeElement?.closest('#booking-info');
      this.cancelSwipe();
      this.swipeDirection.set(null);
      this.calendarExpanded.set(false);
      this.closeDetails(false);
      if (isDayView) this.selectedDay.set(new Date());
      else {
        const selected = this.selectedDay();
        this.weekStart.set(this.monday(selected));
        this.pickerMonth.set(new Date(selected.getFullYear(), selected.getMonth(), 1));
      }
      this.isDayView.set(isDayView);
      if (restoreFocus) {
        afterNextRender(() => this.fullscreenToggle()?.nativeElement.focus(), { injector: this.injector });
      }
    }
  }

  private isPhoneViewport(): boolean {
    const viewport = this.document.defaultView;
    return !!viewport && (
      viewport.innerWidth <= PHONE_MAX_WIDTH ||
      (viewport.innerHeight <= PHONE_MAX_WIDTH &&
        typeof viewport.matchMedia === 'function' &&
        viewport.matchMedia('(pointer: coarse)').matches)
    );
  }

  exitFullscreenOnEscape(): void {
    if (
      this.isFullscreen() &&
      !this.detailsOpen() &&
      !this.pendingMove() &&
      !this.createOpen() &&
      !this.profileEditorOpen()
    ) {
      this.toggleFullscreen();
    }
  }

  updateSearch(event: Event): void {
    this.searchChanged.emit((event.target as HTMLInputElement).value);
  }

  openCreate(date: string, time: string, event: Event): void {
    if (this.isSaving() || this.availabilityLoading()) return;
    const [hour, minute] = time.split(':').map(Number);
    const durations = this.availableDurations(date, hour * 60 + minute);
    if (!durations.length) {
      this.toast.open('Dette tidsrum er ikke længere tilgængeligt.', 'error');
      return;
    }
    this.showCreate(date, time, durations, event);
  }

  updateCreateSlot(slot: { date: string; start: string }): void {
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(slot.start);
    const durations = match
      ? this.availableDurations(slot.date, Number(match[1]) * 60 + Number(match[2]))
      : [];
    this.createDurations.set(durations);
    this.createDialog().updateDurations(durations);
  }

  private showCreate(date: string, time: string, durations: number[], event: Event): void {
    this.closeDetails(false);
    this.createTrigger = event.currentTarget instanceof HTMLButtonElement ? event.currentTarget : null;
    this.createDurations.set(durations);
    this.createOpen.set(true);
    this.createDialog().open(date, time, durations);
  }

  closeCreate(created: boolean): void {
    this.createOpen.set(false);
    if (!created && this.createTrigger?.isConnected && !this.createTrigger.disabled) {
      this.createTrigger.focus();
    } else {
      this.calendarTitle()?.nativeElement.focus();
    }
    this.createTrigger = null;
  }

  focusCalendar(): void {
    if (this.isFullscreen()) this.calendarTitle()?.nativeElement.focus();
  }

  changePeriod(offset: number): void {
    this.closeDetails(false);
    if (this.isDayView()) {
      this.selectedDay.update(
        (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset),
      );
    } else {
      this.weekStart.update(
        (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset * 7),
      );
    }
  }

  changePickerMonth(offset: number): void {
    this.pickerMonth.update(
      (month) => new Date(month.getFullYear(), month.getMonth() + offset, 1),
    );
  }

  selectPickerDay(date: Date): void {
    this.closeDetails(false);
    this.selectedDay.set(date);
    this.weekStart.set(this.monday(date));
  }

  startSwipe(event: TouchEvent): void {
    if (!this.isDayView() || event.touches.length !== 1) {
      this.cancelSwipe();
      return;
    }
    this.swipeDirection.set(null);
    const touch = event.touches[0];
    this.swipeStart = {
      identifier: touch.identifier, x: touch.clientX, y: touch.clientY, direction: 'pending',
      informationHeight: this.isFullscreen()
        ? Math.max(1, this.informationContent().nativeElement.getBoundingClientRect().height)
        : 1,
    };
  }

  moveSwipe(event: TouchEvent): void {
    const start = this.swipeStart;
    if (!start || !this.isDayView()) return;
    if (event.touches.length !== 1) {
      this.cancelSwipe();
      return;
    }
    const touch = event.touches[0];
    if (touch.identifier !== start.identifier) {
      this.cancelSwipe();
      return;
    }
    const x = touch.clientX - start.x;
    const y = touch.clientY - start.y;
    if (start.direction === 'pending' && Math.max(Math.abs(x), Math.abs(y)) >= SWIPE_DIRECTION_THRESHOLD) {
      start.direction = Math.abs(x) > Math.abs(y) ? 'horizontal' : 'vertical';
      if (start.direction === 'horizontal') {
        this.closeDetails(false);
        this.swipeDragging.set(true);
      } else if (this.isFullscreen()) {
        this.closeDetails(false);
      }
    }
    if (start.direction === 'horizontal') this.swipeOffset.set(x);
    if (start.direction === 'vertical' && this.isFullscreen()) {
      const initial = this.calendarExpanded() ? 0 : 1;
      this.resizeReveal.set(Math.max(0, Math.min(1, initial + y / start.informationHeight)));
    }
  }

  endSwipe(event: TouchEvent): void {
    const start = this.swipeStart;
    this.cancelSwipe();
    if (!start || !this.isDayView() || event.touches.length !== 0) return;
    const touch = Array.from(event.changedTouches).find((item) => item.identifier === start.identifier);
    if (!touch) return;
    const x = touch.clientX - start.x;
    const y = touch.clientY - start.y;
    if (start.direction !== 'vertical' && Math.abs(x) >= SWIPE_MIN_DISTANCE && Math.abs(x) > Math.abs(y)) {
      this.swipeDirection.set(x < 0 ? 'next' : 'previous');
      this.changePeriod(x < 0 ? 1 : -1);
    } else if (
      this.isFullscreen() &&
      start.direction !== 'horizontal' &&
      Math.abs(y) >= SWIPE_MIN_DISTANCE &&
      Math.abs(y) > Math.abs(x)
    ) {
      this.setCalendarExpanded(y < 0);
    }
  }

  finishSwipeAnimation(event: AnimationEvent): void {
    if (event.target === event.currentTarget) this.swipeDirection.set(null);
  }

  cancelSwipe(): void {
    this.swipeStart = null;
    this.swipeDragging.set(false);
    this.swipeOffset.set(0);
    this.resizeReveal.set(null);
  }

  selectDay(event: Event): void {
    const date = (event.target as HTMLInputElement).valueAsDate;
    if (!date) return;
    this.cancelSwipe();
    this.swipeDirection.set(null);
    this.closeDetails(false);
    this.selectedDay.set(new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  }

  goToToday(): void {
    this.cancelSwipe();
    this.swipeDirection.set(null);
    this.closeDetails(false);
    const today = new Date();
    this.selectedDay.set(today);
    if (!this.isDayView()) {
      this.weekStart.set(this.monday(today));
      this.pickerMonth.set(new Date(today.getFullYear(), today.getMonth(), 1));
    }
  }

  private setSelectedBooking(booking: Booking): void {
    this.selectedId.set(booking.id);
    this.moveDate.set(booking.date);
    this.moveTime.set(this.formatTime(booking.timePeriod.start));
    this.confirmingCancel.set(false);
    this.bookingSelected.emit(booking.uid);
  }

  selectBooking(booking: Booking, event?: Event): void {
    this.bookingTrigger = event?.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    this.setSelectedBooking(booking);
    this.detailsOpen.set(true);
    afterNextRender(
      () => {
        if (this.detailsOpen() && !this.pendingMove()) this.bookingDetails()?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }

  openBooking(booking: Booking): void {
    this.closeDetails(false);
    this.bookingOpened.emit(booking.uid);
  }

  closeDetails(restoreFocus = true): void {
    this.detailsOpen.set(false);
    this.confirmingCancel.set(false);
    if (restoreFocus) {
      if (this.bookingTrigger?.isConnected) this.bookingTrigger.focus();
      else this.calendarTitle()?.nativeElement.focus();
    }
    this.bookingTrigger = null;
  }

  onDetailsOutsideClick(event: MouseEvent): void {
    if (event.target instanceof Node && this.bookingTrigger?.contains(event.target)) return;
    this.closeDetails(false);
  }

  startDrag(booking: Booking, event: DragEvent): void {
    if (this.isSaving()) {
      event.preventDefault();
      return;
    }
    this.closeDetails(false);
    this.draggedId = booking.id;
    this.dragOrigin = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    event.dataTransfer?.setData('text/plain', booking.id);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  }

  allowDrop(event: DragEvent): void {
    if (this.draggedId && !this.isSaving()) event.preventDefault();
  }

  dropOnDay(date: string, event: DragEvent): void {
    event.preventDefault();
    const booking = this.bookings().find((item) => item.id === this.draggedId);
    this.draggedId = null;
    if (!booking || this.isSaving()) return;
    const column = event.currentTarget as HTMLElement;
    const bounds = column.getBoundingClientRect();
    if (bounds.height <= 0) {
      this.toast.open('Tidspunktet kunne ikke bestemmes. Prøv igen.', 'error');
      return;
    }
    const fraction = Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height));
    const slot = Math.min(
      CALENDAR_MINUTES / SLOT_MINUTES - 1,
      Math.floor((fraction * CALENDAR_MINUTES) / SLOT_MINUTES),
    );
    const minutes = CALENDAR_START + slot * SLOT_MINUTES;
    this.pendingMove.set({
      booking,
      date,
      time: `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`,
    });
    this.moveDialog().nativeElement.showModal();
    afterNextRender(
      () => {
        if (this.pendingMove()) this.dismissMoveButton()?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }

  endDrag(): void {
    this.draggedId = null;
  }

  dismissMove(): void {
    this.pendingMove.set(null);
    this.moveDialog().nativeElement.close();
    if (this.dragOrigin?.isConnected) this.dragOrigin.focus();
    else this.calendarTitle()?.nativeElement.focus();
    this.dragOrigin = null;
  }

  async confirmMove(): Promise<void> {
    const pending = this.pendingMove();
    if (!pending || this.isSaving()) return;
    const booking = this.bookings().find((item) => item.id === pending.booking.id);
    this.pendingMove.set(null);
    this.moveDialog().nativeElement.close();
    this.dragOrigin = null;
    if (!booking) {
      this.calendarTitle()?.nativeElement.focus();
      this.toast.open('Bookingen findes ikke længere.', 'error');
      return;
    }
    this.setSelectedBooking(booking);
    this.moveDate.set(pending.date);
    this.moveTime.set(pending.time);
    await this.saveMove();
  }

  setMoveDate(event: Event): void {
    this.moveDate.set((event.target as HTMLInputElement).value);
  }
  setMoveTime(event: Event): void {
    this.moveTime.set((event.target as HTMLInputElement).value);
  }

  async saveMove(): Promise<void> {
    const booking = this.selectedBooking();
    if (!booking || this.isSaving()) return;
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(this.moveTime());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(this.moveDate()) || !match) {
      this.toast.open('Vælg en gyldig dato og starttid.', 'error');
      return;
    }
    const start = Number(match[1]) * 60 + Number(match[2]);
    const duration = this.minutes(booking.timePeriod.end) - this.minutes(booking.timePeriod.start);
    const end = start + duration;
    if (duration <= 0 || end >= 24 * 60) {
      this.toast.open('Bookingen skal slutte før midnat.', 'error');
      return;
    }
    const timePeriod: TimePeriod = { start: this.time(start), end: this.time(end) };
    if (booking.date === this.moveDate() && this.minutes(booking.timePeriod.start) === start) {
      this.toast.open('Vælg en ny dato eller tid.', 'error');
      return;
    }
    this.isSaving.set(true);
    try {
      const result = await this.adminFunctions.rescheduleCalendarBooking(
        booking,
        this.moveDate(),
        timePeriod,
      );
      this.bookingFacade.updateBooking(result.booking);
      if (this.detailsOpen()) {
        this.closeDetails(false);
        this.calendarTitle()?.nativeElement.focus();
      }
      this.toast.open(
        result.notificationSent
          ? 'Bookingen er flyttet, og kunden er informeret.'
          : 'Bookingen er flyttet, men mailen kunne ikke sendes. Kontakt kunden.',
        result.notificationSent ? 'success' : 'warning',
      );
    } catch (error) {
      this.toast.open(
        error instanceof Error ? error.message : 'Bookingen kunne ikke flyttes.',
        'error',
      );
    } finally {
      this.isSaving.set(false);
    }
  }

  async cancelBooking(): Promise<void> {
    const booking = this.selectedBooking();
    if (!booking || this.isSaving() || !this.confirmingCancel()) return;
    this.isSaving.set(true);
    try {
      const result = await this.adminFunctions.cancelCalendarBooking(booking);
      this.bookingFacade.deleteBooking(booking.id);
      this.closeDetails(false);
      this.selectedId.set(null);
      this.confirmingCancel.set(false);
      this.calendarTitle()?.nativeElement.focus();
      this.toast.open(
        result.notificationSent
          ? 'Bookingen er aflyst, og kunden er informeret.'
          : 'Bookingen er aflyst, men mailen kunne ikke sendes. Kontakt kunden.',
        result.notificationSent ? 'success' : 'warning',
      );
    } catch (error) {
      this.toast.open(
        error instanceof Error ? error.message : 'Bookingen kunne ikke aflyses.',
        'error',
      );
    } finally {
      this.isSaving.set(false);
    }
  }

  requestCancel(): void {
    this.confirmingCancel.set(true);
    afterNextRender(() => this.confirmCancel()?.nativeElement.focus(), { injector: this.injector });
  }

  dismissCancel(): void {
    this.confirmingCancel.set(false);
    this.cancelTrigger()?.nativeElement.focus();
  }

  formatTime(time: TimePeriod['start']): string {
    return `${String(time.hour).padStart(2, '0')}:${String(time.minute).padStart(2, '0')}`;
  }

  private calendarBlocks(date: string, weekday: number): { top: number; height: number; label: string }[] {
    const availability = this.availability();
    if (!availability) return [];

    const blocks = availability.dateBlocks.filter((block) => dateBlockMatches(date, block));
    if (availability.blockedDays.includes(weekday) || blocks.some((block) => !block.timePeriod)) {
      return [{ top: 0, height: 100, label: 'Hele dagen blokeret' }];
    }

    return blocks.flatMap((block) => {
      if (!block.timePeriod) return [];
      const start = Math.max(CALENDAR_START, this.minutes(block.timePeriod.start));
      const end = Math.min(CALENDAR_END, this.minutes(block.timePeriod.end));
      if (end <= start) return [];
      return [{
        top: ((start - CALENDAR_START) * 100) / CALENDAR_MINUTES,
        height: ((end - start) * 100) / CALENDAR_MINUTES,
        label: `Blokeret kl. ${this.formatTime(block.timePeriod.start)}–${this.formatTime(block.timePeriod.end)}`,
      }];
    });
  }

  private availableDurations(date: string, startMinutes: number): number[] {
    if (!this.availability()) return [];
    const startText = this.formatTime(this.time(startMinutes));
    const start = moment.tz(`${date} ${startText}`, 'YYYY-MM-DD HH:mm', true, 'Europe/Copenhagen');
    if (!start.isValid() || start.format('YYYY-MM-DD HH:mm') !== `${date} ${startText}` ||
        !start.isAfter(moment())) return [];
    return ADMIN_CALENDAR_BOOKING_DURATIONS.filter((duration) => {
      const endMinutes = startMinutes + duration;
      if (endMinutes >= 24 * 60) return false;
      const period: TimePeriod = { start: this.time(startMinutes), end: this.time(endMinutes) };
      const endText = `${date} ${this.formatTime(period.end)}`;
      const end = moment.tz(endText, 'YYYY-MM-DD HH:mm', true, 'Europe/Copenhagen');
      return end.isValid() && end.format('YYYY-MM-DD HH:mm') === endText && end.isAfter(start) &&
        !this.allBookings().some((booking) =>
          booking.date === date && periodsOverlap(period, booking.timePeriod),
        );
    });
  }

  private placeBookings(bookings: Booking[]): CalendarBooking[] {
    const lanes: number[] = [];
    const items = [...bookings]
      .sort((a, b) => this.minutes(a.timePeriod.start) - this.minutes(b.timePeriod.start))
      .map((booking) => {
        const start = Math.max(CALENDAR_START, this.minutes(booking.timePeriod.start));
        const end = Math.min(CALENDAR_END, Math.max(start + SLOT_MINUTES, this.minutes(booking.timePeriod.end)));
        let lane = lanes.findIndex((laneEnd) => laneEnd <= start);
        if (lane < 0) lane = lanes.length;
        lanes[lane] = end;
        return {
          booking,
          top: ((start - CALENDAR_START) * 100) / CALENDAR_MINUTES,
          height: ((end - start) * 100) / CALENDAR_MINUTES,
          lane,
          lanes: 0,
        };
      });
    return items.map((item) => ({ ...item, lanes: lanes.length || 1 }));
  }

  private minutes(time: TimePeriod['start']): number {
    return Number(time.hour) * 60 + Number(time.minute);
  }
  private time(minutes: number): TimePeriod['start'] {
    return {
      hour: String(Math.floor(minutes / 60)).padStart(2, '0'),
      minute: String(minutes % 60).padStart(2, '0'),
    };
  }
  private monday(date: Date): Date {
    return new Date(
      date.getFullYear(),
      date.getMonth(),
      date.getDate() - ((date.getDay() + 6) % 7),
    );
  }
  private dateValue(date: Date): string {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }
}
