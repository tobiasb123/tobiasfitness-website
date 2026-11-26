import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { UserProfile } from '@models/auth/interfaces';
import { Service } from '@models/booking/interfaces';
import { BookingFacade } from '@modules/booking';
import { BookingFunctionsService } from '../../../booking/services/booking-functions/booking-functions.service';
import { ToastService } from '../../../core/services/toast/toast.service';
import { AdminFunctionsService } from '../../services/admin-functions.service';

@Component({
  selector: 'app-booking-create-dialog',
  imports: [ReactiveFormsModule],
  template: `
    <dialog #dialog aria-labelledby="create-booking-title" (cancel)="onCancel($event)">
      <h3 id="create-booking-title">Opret booking</h3>
      <p>Blokerede dage og tider kan overstyres. Kunden får en bekræftelse på mail.</p>
      @if (loading()) {
        <p role="status">Henter ydelser…</p>
      } @else if (loadError()) {
        <p role="alert">{{ loadError() }}</p>
        <button type="button" (click)="loadServices()">Prøv igen</button>
      } @else {
        <form [formGroup]="form" (ngSubmit)="create()">
          <fieldset [disabled]="saving()">
          <label for="create-date">Dato</label>
          <input id="create-date" type="date" [value]="date()" (input)="changeDate($event)" />
          <div class="start-time-fields" role="group" aria-label="Starttid">
            <label for="create-start-hour">
              Starttime
              <select id="create-start-hour" (change)="changeStartPart('hour', $event)">
                @for (hour of hours; track hour) {
                  <option [value]="hour" [selected]="start().slice(0, 2) === hour">{{ hour }}</option>
                }
              </select>
            </label>
            <label for="create-start-minute">
              Startminut
              <select id="create-start-minute" (change)="changeStartPart('minute', $event)">
                @for (minute of minutes; track minute) {
                  <option [value]="minute" [selected]="start().slice(3) === minute">{{ minute }}</option>
                }
              </select>
            </label>
          </div>
          <label for="create-customer">Kunde</label>
          <select id="create-customer" formControlName="uid">
            <option value="">Vælg kunde</option>
            @for (user of users(); track user.uid) {
              <option [value]="user.uid">
                {{ user.firstName }} {{ user.lastName }} · {{ user.email }}
              </option>
            }
          </select>
          <label for="create-service">Ydelse</label>
          <select id="create-service" formControlName="serviceId">
            <option value="">Vælg ydelse</option>
            @for (service of services(); track service.id) {
              <option [value]="service.id">{{ service.title }}</option>
            }
          </select>
          <label for="create-duration">Varighed</label>
          <select id="create-duration" formControlName="durationMinutes">
            @for (duration of durations(); track duration) {
              <option [value]="duration">{{ duration }} minutter</option>
            }
          </select>
          @if (!users().length) {
            <p>Der er ingen kunder at vælge.</p>
          }
          @if (!services().length) {
            <p>Der er ingen ydelser at vælge.</p>
          }
          @if (!durations().length) {
            <p role="status">Ingen ledige varigheder på dette tidspunkt. Vælg en anden dato eller tid.</p>
          }
          @if (formError()) {
            <p role="alert">{{ formError() }}</p>
          }
          <button type="submit" [disabled]="saving() || form.invalid || !durations().length">
            {{ saving() ? 'Opretter…' : 'Opret booking' }}
          </button>
          </fieldset>
        </form>
      }
      <button type="button" autofocus [disabled]="saving()" (click)="close()">Annuller</button>
      @if (saving()) {
        <p role="status">Opretter booking…</p>
      }
    </dialog>
  `,
  styles: `
    dialog {
      box-sizing: border-box;
      width: min(440px, calc(100vw - 32px));
      max-height: calc(100dvh - 32px);
      overflow: auto;
      padding: 24px;
      border: 1px solid #cbd5e1;
      border-radius: 12px;
      color: #0f172a;
      background: white;
    }
    dialog::backdrop {
      background: rgb(15 23 42 / 0.6);
    }
    h3 {
      margin: 0;
      color: #0f172a;
      text-shadow: none;
    }
    p {
      margin: 12px 0;
      overflow-wrap: anywhere;
    }
    form {
      margin: 16px 0;
    }
    fieldset {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 8px;
      min-width: 0;
      margin: 0;
      padding: 0;
      border: 0;
    }
    fieldset input,
    fieldset select,
    fieldset button {
      width: 100%;
      min-width: 0;
    }
    label {
      font-weight: 600;
    }
    .start-time-fields {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 12px;
    }
    .start-time-fields label {
      display: grid;
      gap: 8px;
    }
    button,
    select,
    input {
      box-sizing: border-box;
      min-height: 40px;
      padding: 6px 12px;
      border: 1px solid #94a3b8;
      border-radius: 8px;
      background: white;
      color: #0f172a;
      font: inherit;
    }
    button {
      cursor: pointer;
      font-weight: 600;
    }
    button:disabled {
      cursor: not-allowed;
      opacity: 0.6;
    }
    button:focus-visible,
    select:focus-visible,
    input:focus-visible {
      outline: 3px solid #2563eb;
      outline-offset: 2px;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BookingCreateDialogComponent {
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly booking = inject(BookingFunctionsService);
  private readonly admin = inject(AdminFunctionsService);
  private readonly facade = inject(BookingFacade);
  private readonly toast = inject(ToastService);

  readonly users = input<UserProfile[]>([]);
  readonly durations = input<number[]>([]);
  readonly closed = output<boolean>();
  readonly slotChanged = output<{ date: string; start: string }>();
  readonly date = signal('');
  readonly start = signal('');
  readonly hours = Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, '0'));
  readonly minutes = ['00', '15', '30', '45'];
  readonly services = signal<Service[]>([]);
  readonly loading = signal(false);
  readonly loadError = signal('');
  readonly saving = signal(false);
  readonly formError = signal('');
  private loadVersion = 0;
  readonly form = new FormGroup({
    uid: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    serviceId: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    durationMinutes: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });

  open(date: string, start: string, durations: number[]): void {
    this.date.set(date);
    this.start.set(start);
    this.form.reset({ uid: '', serviceId: '', durationMinutes: String(durations[0] ?? '') });
    this.formError.set('');
    this.dialog().nativeElement.showModal();
    void this.loadServices();
  }

  changeDate(event: Event): void {
    this.date.set((event.target as HTMLInputElement).value);
    this.formError.set('');
    this.slotChanged.emit({ date: this.date(), start: this.start() });
  }

  changeStartPart(part: 'hour' | 'minute', event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.start.set(part === 'hour' ? `${value}:${this.start().slice(3)}` : `${this.start().slice(0, 2)}:${value}`);
    this.formError.set('');
    this.slotChanged.emit({ date: this.date(), start: this.start() });
  }

  updateDurations(durations: number[]): void {
    if (!durations.includes(Number(this.form.controls.durationMinutes.value))) {
      this.form.controls.durationMinutes.setValue(String(durations[0] ?? ''));
    }
  }

  async loadServices(): Promise<void> {
    const version = ++this.loadVersion;
    this.loading.set(true);
    this.loadError.set('');
    try {
      const services = await this.booking.getServices();
      if (version === this.loadVersion) this.services.set(services);
    } catch {
      if (version === this.loadVersion)
        this.loadError.set('Ydelserne kunne ikke hentes. Prøv igen.');
    } finally {
      if (version === this.loadVersion) this.loading.set(false);
    }
  }

  onCancel(event: Event): void {
    event.preventDefault();
    this.close();
  }

  close(): void {
    if (this.saving()) return;
    this.loadVersion++;
    this.dialog().nativeElement.close();
    this.closed.emit(false);
  }

  async create(): Promise<void> {
    if (this.form.invalid || this.saving()) return;
    const { uid, serviceId, durationMinutes } = this.form.getRawValue();
    const duration = Number(durationMinutes);
    if (!this.durations().includes(duration)) {
      this.formError.set('Det valgte tidsrum er ikke længere tilgængeligt.');
      return;
    }
    this.formError.set('');
    this.saving.set(true);
    let result: Awaited<ReturnType<AdminFunctionsService['createCalendarBooking']>>;
    try {
      result = await this.admin.createCalendarBooking({
        uid,
        serviceId,
        date: this.date(),
        start: this.start(),
        durationMinutes: duration,
      });
    } catch (error) {
      this.formError.set(error instanceof Error ? error.message : 'Bookingen kunne ikke oprettes.');
      return;
    } finally {
      this.saving.set(false);
    }
    this.facade.newBooking(result.booking);
    this.dialog().nativeElement.close();
    this.closed.emit(true);
    this.toast.open(
      result.notificationSent
        ? 'Bookingen er oprettet, og kunden er informeret.'
        : 'Bookingen er oprettet, men mailen kunne ikke sendes. Kontakt kunden.',
      result.notificationSent ? 'success' : 'warning',
    );
  }
}
