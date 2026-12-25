import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';

interface CalendarDay {
  date: string;
  day: number;
  currentMonth: boolean;
  available: boolean;
  label: string;
}

@Component({
  selector: 'app-reschedule-calendar',
  templateUrl: './reschedule-calendar.component.html',
  styleUrl: './reschedule-calendar.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RescheduleCalendarComponent {
  readonly idPrefix = input.required<string>();
  readonly minimumDate = input.required<string>();
  readonly selectedDate = input('');
  readonly disabled = input(false);
  readonly isDateAvailable = input.required<(date: string) => boolean>();
  readonly dateSelected = output<string>();

  readonly open = signal(false);
  private readonly requestedMonth = signal('');
  readonly month = computed(() => {
    const minimumMonth = this.minimumDate().slice(0, 7);
    return this.requestedMonth() >= minimumMonth ? this.requestedMonth() : minimumMonth;
  });
  readonly canGoBack = computed(() => this.month() > this.minimumDate().slice(0, 7));
  readonly monthLabel = computed(() =>
    new Intl.DateTimeFormat('da-DK', { month: 'long', year: 'numeric', timeZone: 'UTC' })
      .format(this.monthDate(this.month())),
  );
  readonly selectedLabel = computed(() => {
    const date = this.selectedDate();
    return date
      ? new Intl.DateTimeFormat('da-DK', {
        day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
      }).format(new Date(`${date}T00:00:00Z`))
      : 'Vælg en dato';
  });
  readonly days = computed<CalendarDay[]>(() => {
    const month = this.month();
    const first = this.monthDate(month);
    const offset = (first.getUTCDay() + 6) % 7;
    const formatter = new Intl.DateTimeFormat('da-DK', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
    });
    return Array.from({ length: 42 }, (_, index) => {
      const day = new Date(first.getTime());
      day.setUTCDate(1 - offset + index);
      const date = day.toISOString().slice(0, 10);
      const available = date >= this.minimumDate() && this.isDateAvailable()(date);
      return {
        date,
        day: day.getUTCDate(),
        currentMonth: date.slice(0, 7) === month,
        available,
        label: `${formatter.format(day)} – ${available ? 'ledige tider' : 'ingen ledige tider'}`,
      };
    });
  });
  readonly weekDays = ['ma', 'ti', 'on', 'to', 'fr', 'lø', 'sø'];

  toggle(): void {
    if (!this.open()) {
      this.requestedMonth.set((this.selectedDate() || this.minimumDate()).slice(0, 7));
    }
    this.open.update((open) => !open);
  }

  changeMonth(offset: number): void {
    if (offset < 0 && !this.canGoBack()) {
      return;
    }
    const date = this.monthDate(this.month());
    date.setUTCMonth(date.getUTCMonth() + offset);
    this.requestedMonth.set(date.toISOString().slice(0, 7));
  }

  select(day: CalendarDay): void {
    if (!this.disabled() && day.available) {
      this.open.set(false);
      this.dateSelected.emit(day.date);
    }
  }

  closeOnEscape(event: Event, trigger: HTMLButtonElement): void {
    if (this.open()) {
      this.open.set(false);
      event.stopPropagation();
      trigger.focus();
    }
  }

  private monthDate(month: string): Date {
    return new Date(`${month}-01T00:00:00Z`);
  }
}
