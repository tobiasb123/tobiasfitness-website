import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  input,
  output,
  signal,
} from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import {
  DEFAULT_BLOCKED_DAYS,
  dateBlockMatches,
  earliestBookingDate,
  isDateBlocked,
  periodsOverlap,
} from '@models/booking/booking-availability';
import { BookedSlot, BookingDateBlock } from '@models/booking/interfaces';

interface CalendarDay {
  value: string;
  day: number;
  inCurrentMonth: boolean;
  disabled: boolean;
  label: string;
}

interface TimeOptionItem {
  value: string;
  isBooked: boolean;
}

@Component({
  selector: 'app-booking-schedule-step',
  imports: [ReactiveFormsModule],
  templateUrl: './booking-schedule-step.component.html',
  styleUrl: './booking-schedule-step.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BookingScheduleStepComponent {
  active = input(false);
  showButtonGroup = input(false);
  isBooking = input(false);
  hourOptions = input<string[]>([]);
  blockedWeekdays = input<number[]>(DEFAULT_BLOCKED_DAYS);
  bookedSlots = input<BookedSlot[]>([]);
  dateBlocks = input<BookingDateBlock[]>([]);
  programStart = input<string | null>(null);
  programEnd = input<string | null>(null);
  dateControl = input.required<FormControl<string | null>>();
  timeControl = input.required<FormControl<string | null>>();

  readonly selectedDate = signal<string | null>(null);

  private readonly minimumDateValue = earliestBookingDate();
  readonly calendarOpen = signal(false);
  readonly calendarMonth = signal(this.monthStart(this.parseDateValue(this.minimumDateValue)));
  readonly weekDays = ['ma', 'ti', 'on', 'to', 'fr', 'lø', 'sø'];
  readonly monthLabel = computed(() =>
    new Intl.DateTimeFormat('da-DK', { month: 'long', year: 'numeric' }).format(
      this.calendarMonth(),
    ),
  );
  readonly calendarDays = computed(() => this.buildCalendarDays(this.calendarMonth()));

  readonly timeOptionItems = computed<TimeOptionItem[]>(() => {
    const date = this.selectedDate();
    return this.hourOptions().map((hour) => {
      const [start, end] = hour.split(' - ').map((time) => {
        const [hour, minute] = time.split(':');
        return { hour, minute };
      });
      return {
        value: hour,
        isBooked:
          (date !== null &&
            this.bookedSlots().some(
              (slot) =>
                slot.date === date && !!slot.timePeriod &&
                periodsOverlap({ start, end }, slot.timePeriod),
            )) ||
          (date !== null && isDateBlocked(date, { start, end }, this.dateBlocks())),
      };
    });
  });
  readonly availableTimeOptions = computed(() =>
    this.timeOptionItems().filter((option) => !option.isBooked),
  );

  constructor() {
    effect((onCleanup) => {
      const control = this.dateControl();
      this.selectedDate.set(control.value);
      const subscription = control.valueChanges.subscribe((value) => this.selectedDate.set(value));
      onCleanup(() => subscription.unsubscribe());
    });
    effect(() => {
      const date = this.selectedDate();
      const availableOptions = this.availableTimeOptions();
      const control = this.timeControl();
      if (date && control.value && !availableOptions.some((option) => option.value === control.value)) {
        control.setValue(null);
      }
    });
  }

  selectedDateLabel(): string {
    const value = this.selectedDate();
    if (!value) {
      return '';
    }

    return new Intl.DateTimeFormat('da-DK', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(this.parseDateValue(value));
  }
  readonly canGoToPreviousMonth = computed(
    () => this.calendarMonth().getTime() > this.monthStart(this.minimumDate).getTime(),
  );
  readonly minimumDateLabel = new Intl.DateTimeFormat('da-DK', {
    day: 'numeric',
    month: 'long',
  }).format(this.minimumDate);

  backRequested = output<void>();

  get minimumDate(): Date {
    return this.parseDateValue(this.minimumDateValue);
  }

  toggleCalendar(): void {
    if (this.calendarOpen()) {
      this.closeCalendar();
      return;
    }

    const selectedValue = this.dateControl().value;
    if (selectedValue) {
      this.calendarMonth.set(this.monthStart(this.parseDateValue(selectedValue)));
    } else {
      const start = this.programStart();
      if (start && start >= this.minimumDateValue) {
        this.calendarMonth.set(this.monthStart(this.parseDateValue(start)));
      }
    }

    this.calendarOpen.set(true);
  }

  closeCalendar(): void {
    this.calendarOpen.set(false);
  }

  selectTime(time: string): void {
    if (
      this.isBooking() ||
      !this.selectedDate() ||
      !this.availableTimeOptions().some((option) => option.value === time)
    ) {
      return;
    }

    this.timeControl().setValue(time);
    this.timeControl().markAsTouched();
  }

  goToPreviousMonth(): void {
    if (this.canGoToPreviousMonth()) {
      this.calendarMonth.update((month) => new Date(month.getFullYear(), month.getMonth() - 1, 1));
    }
  }

  goToNextMonth(): void {
    this.calendarMonth.update((month) => new Date(month.getFullYear(), month.getMonth() + 1, 1));
  }

  selectDate(day: CalendarDay): void {
    if (day.disabled) {
      return;
    }

    this.selectedDate.set(day.value);
    this.dateControl().setValue(day.value);
    this.dateControl().markAsTouched();

    // If currently selected time is booked on the newly selected date, clear it
    const currentTime = this.timeControl().value;
    if (
      currentTime &&
      this.timeOptionItems().some((option) => option.value === currentTime && option.isBooked)
    ) {
      this.timeControl().setValue(null);
    }

    this.closeCalendar();
  }

  onBack(): void {
    this.backRequested.emit();
  }

  private buildCalendarDays(month: Date): CalendarDay[] {
    const programStart = this.programStart();
    const programEnd = this.programEnd();
    const firstOfMonth = new Date(month.getFullYear(), month.getMonth(), 1);
    const mondayOffset = (firstOfMonth.getDay() + 6) % 7;
    const gridStart = new Date(month.getFullYear(), month.getMonth(), 1 - mondayOffset);

    return Array.from({ length: 42 }, (_, index) => {
      const date = new Date(
        gridStart.getFullYear(),
        gridStart.getMonth(),
        gridStart.getDate() + index,
      );
      const value = this.toDateValue(date);
      const dayName = new Intl.DateTimeFormat('da-DK', { weekday: 'long' }).format(date);

      return {
        value,
        day: date.getDate(),
        inCurrentMonth: date.getMonth() === month.getMonth(),
        disabled:
          value < this.minimumDateValue ||
          (!!programStart && value < programStart) ||
          (!!programEnd && value > programEnd) ||
          this.blockedWeekdays().includes(date.getDay()) ||
          this.dateBlocks().some(
            (block) => block.timePeriod === null && dateBlockMatches(value, block),
          ),
        label: `${dayName} ${date.getDate()}. ${new Intl.DateTimeFormat('da-DK', {
          month: 'long',
          year: 'numeric',
        }).format(date)}`,
      };
    });
  }

  private monthStart(date: Date): Date {
    return new Date(date.getFullYear(), date.getMonth(), 1);
  }

  private parseDateValue(value: string): Date {
    const [year, month, day] = value.split('-').map(Number);
    return new Date(year, month - 1, day);
  }

  private toDateValue(date: Date): string {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
      date.getDate(),
    ).padStart(2, '0')}`;
  }
}
