import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnDestroy,
  OnInit,
  signal,
} from '@angular/core';
import {
  BookingAvailability,
  BookingBlockRecurrence,
  BookingDateBlock,
} from '@models/booking/interfaces';
import { dateBlockMatches } from '@models/booking/booking-availability';
import { AdminFunctionsService } from '../../services/admin-functions.service';
import { ToastService } from '../../../core/services/toast/toast.service';
import { ContactFunctionsService } from '../../../contact/services/contact-functions/contact-functions.service';

interface EditableTimePeriod {
  start: string;
  end: string;
}

@Component({
  selector: 'app-booking-availability',
  templateUrl: './booking-availability.component.html',
  styleUrl: './booking-availability.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BookingAvailabilityComponent implements OnInit, OnDestroy {
  private readonly adminFunctions = inject(AdminFunctionsService);
  private readonly contactFunctions = inject(ContactFunctionsService);
  private readonly toast = inject(ToastService);
  private readonly today = signal(this.dateValue(new Date()));
  private midnightTimer: ReturnType<typeof setTimeout> | undefined;

  readonly weekdays = ['ma', 'ti', 'on', 'to', 'fr', 'lø', 'sø'];
  readonly periods = signal<EditableTimePeriod[]>([]);
  readonly dateBlocks = signal<BookingDateBlock[]>([]);
  readonly selectedDates = signal<string[]>([]);
  readonly blockMode = signal<'all-day' | 'period'>('all-day');
  readonly blockStart = signal('');
  readonly blockEnd = signal('');
  readonly recurrence = signal<BookingBlockRecurrence>('none');
  readonly calendarMonth = signal(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  readonly monthLabel = computed(() =>
    new Intl.DateTimeFormat('da-DK', { month: 'long', year: 'numeric' }).format(
      this.calendarMonth(),
    ),
  );
  readonly calendarDays = computed(() => {
    const month = this.calendarMonth();
    const offset = (month.getDay() + 6) % 7;
    return Array.from(
      { length: new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate() },
      (_, index) => {
        const date = new Date(month.getFullYear(), month.getMonth(), index + 1);
        const value = this.dateValue(date);
        const isToday = value === this.today();
        const blocks = this.dateBlocks().filter((block) => dateBlockMatches(value, block));
        const blocked = blocks.some((block) => block.timePeriod === null)
          ? 'all-day'
          : blocks.length
            ? 'period'
            : null;
        const status =
          blocked === 'all-day'
            ? ', hele dagen blokeret'
            : blocked === 'period'
              ? ', tidsrum blokeret'
              : '';
        return {
          value,
          day: index + 1,
          offset: index === 0 ? offset : 0,
          blocked,
          isToday,
          label:
            new Intl.DateTimeFormat('da-DK', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            }).format(date) +
            (isToday ? ', i dag' : '') +
            status,
        };
      },
    );
  });
  readonly isLoading = signal(true);
  readonly isLoaded = signal(false);
  readonly isSaving = signal(false);
  readonly loadError = signal('');

  async ngOnInit(): Promise<void> {
    this.scheduleTodayUpdate();
    await this.loadAvailability();
  }

  ngOnDestroy(): void {
    clearTimeout(this.midnightTimer);
  }

  private scheduleTodayUpdate(): void {
    const now = new Date();
    this.today.set(this.dateValue(now));
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    this.midnightTimer = setTimeout(
      () => this.scheduleTodayUpdate(),
      midnight.getTime() - now.getTime(),
    );
  }

  async loadAvailability(): Promise<void> {
    this.isLoading.set(true);
    this.loadError.set('');

    try {
      const availability = await this.contactFunctions.getBookingAvailability();
      this.periods.set(
        availability.timePeriods.map((period) => ({
          start: this.formatTime(period.start.hour, period.start.minute),
          end: this.formatTime(period.end.hour, period.end.minute),
        })),
      );
      this.dateBlocks.set([
        ...availability.blockedDays.map(
          (day): BookingDateBlock => ({
            date: `1970-01-${String(day + 4).padStart(2, '0')}`,
            timePeriod: null,
            recurrence: 'weekly',
          }),
        ),
        ...(availability.dateBlocks ?? []),
      ]);
      this.selectedDates.set([]);
      this.isLoaded.set(true);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Bookingstiderne kunne ikke hentes';
      this.loadError.set(message);
      this.toast.open(message, 'error');
    } finally {
      this.isLoading.set(false);
    }
  }

  changeMonth(offset: number): void {
    this.calendarMonth.update(
      (month) => new Date(month.getFullYear(), month.getMonth() + offset, 1),
    );
  }

  toggleDate(date: string): void {
    this.selectedDates.update((dates) =>
      dates.includes(date) ? dates.filter((value) => value !== date) : [...dates, date].sort(),
    );
  }

  setBlockMode(event: Event): void {
    this.blockMode.set(
      (event.target as HTMLSelectElement).value === 'period' ? 'period' : 'all-day',
    );
  }

  setRecurrence(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    if (value === 'none' || value === 'weekly' || value === 'monthly' || value === 'yearly') {
      this.recurrence.set(value);
    }
  }

  setBlockTime(field: 'start' | 'end', event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    (field === 'start' ? this.blockStart : this.blockEnd).set(value);
  }

  addDateBlocks(): void {
    if (!this.selectedDates().length) {
      this.toast.open('Vælg mindst én dato.', 'error');
      return;
    }
    if (
      this.blockMode() === 'period' &&
      !this.arePeriodsValid([{ start: this.blockStart(), end: this.blockEnd() }])
    ) {
      this.toast.open('Kontrollér det blokerede tidsrum.', 'error');
      return;
    }
    const timePeriod =
      this.blockMode() === 'all-day'
        ? null
        : {
            start: this.parseTime(this.blockStart()),
            end: this.parseTime(this.blockEnd()),
          };
    this.dateBlocks.update((blocks) => [
      ...blocks,
      ...this.selectedDates().map((date) => ({ date, timePeriod, recurrence: this.recurrence() })),
    ]);
    this.selectedDates.set([]);
  }

  blockLabel(block: BookingDateBlock): string {
    const recurrence = block.recurrence ?? 'none';
    const labels: Record<BookingBlockRecurrence, string> = {
      none: 'Gentages ikke',
      weekly: 'Hver uge',
      monthly: 'Hver måned',
      yearly: 'Hvert år',
    };
    const date = new Date(`${block.date}T00:00:00Z`);
    const dateLabel = new Intl.DateTimeFormat(
      'da-DK',
      recurrence === 'weekly'
        ? { weekday: 'long', timeZone: 'UTC' }
        : { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' },
    ).format(date);
    const time = block.timePeriod
      ? `${this.formatTime(block.timePeriod.start.hour, block.timePeriod.start.minute)}–${this.formatTime(block.timePeriod.end.hour, block.timePeriod.end.minute)}`
      : 'Hele dagen';
    return `${dateLabel} · ${time} · ${labels[recurrence]}`;
  }

  private dateValue(date: Date): string {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  updatePeriod(index: number, field: keyof EditableTimePeriod, event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.periods.update((periods) =>
      periods.map((period, periodIndex) =>
        periodIndex === index ? { ...period, [field]: value } : period,
      ),
    );
  }

  addPeriod(): void {
    const occupied = this.periods().map((period) => ({
      start: this.timeValue(period.start),
      end: this.timeValue(period.end),
    }));

    for (const start of [...Array(15).keys()].map((index) => ((index + 8) % 24) * 60)) {
      const end = start + 60;
      if (!occupied.some((period) => start < period.end && end > period.start)) {
        this.periods.update((periods) => [
          ...periods,
          {
            start: this.formatTime(String(Math.floor(start / 60)), '00'),
            end: this.formatTime(String(Math.floor(end / 60)), '00'),
          },
        ]);
        return;
      }
    }

    this.toast.open('Der er ikke plads til flere tidsrum på en time', 'error');
  }

  removePeriod(index: number): void {
    this.periods.update((periods) => periods.filter((_, periodIndex) => periodIndex !== index));
  }

  removeDateBlock(index: number): void {
    this.dateBlocks.update((blocks) => blocks.filter((_, i) => i !== index));
  }

  async saveAvailability(): Promise<void> {
    if (this.isSaving()) {
      return;
    }
    const periods = this.periods();
    if (!this.arePeriodsValid(periods)) {
      this.toast.open(
        'Kontrollér tidsrummene. De skal være gyldige og må ikke overlappe.',
        'error',
      );
      return;
    }
    if (this.selectedDates().length) {
      this.toast.open('Tilføj de valgte datoer, før du gemmer.', 'error');
      return;
    }

    const availability: BookingAvailability = {
      blockedDays: [],
      dateBlocks: this.dateBlocks(),
      timePeriods: periods.map((period) => ({
        start: this.parseTime(period.start),
        end: this.parseTime(period.end),
      })),
    };

    this.isSaving.set(true);
    try {
      await this.adminFunctions.setBookingAvailability(availability);
      this.toast.open('Bookingstiderne er gemt', 'success');
    } catch (error) {
      this.toast.open(
        error instanceof Error ? error.message : 'Bookingstiderne kunne ikke gemmes',
        'error',
      );
    } finally {
      this.isSaving.set(false);
    }
  }

  private arePeriodsValid(periods: EditableTimePeriod[]): boolean {
    const validPeriods = periods.map((period) => ({
      start: this.timeValue(period.start),
      end: this.timeValue(period.end),
    }));

    if (
      validPeriods.some(
        (period) =>
          !Number.isInteger(period.start) ||
          !Number.isInteger(period.end) ||
          period.start < 0 ||
          period.end > 24 * 60 ||
          period.start >= period.end,
      )
    ) {
      return false;
    }

    const sortedPeriods = [...validPeriods].sort((first, second) => first.start - second.start);
    return sortedPeriods.every(
      (period, index) => index === 0 || sortedPeriods[index - 1].end <= period.start,
    );
  }

  private timeValue(value: string): number {
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
    return match ? Number(match[1]) * 60 + Number(match[2]) : Number.NaN;
  }

  private formatTime(hour: string, minute: string): string {
    return `${hour.padStart(2, '0')}:${minute.padStart(2, '0')}`;
  }

  private parseTime(value: string): { hour: string; minute: string } {
    const [hour, minute] = value.split(':');
    return { hour, minute };
  }
}
