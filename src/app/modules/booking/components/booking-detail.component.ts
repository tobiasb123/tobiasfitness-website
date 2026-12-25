import { ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, OnInit, signal, viewChild } from '@angular/core';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { Booking } from '@models/booking/interfaces';
import { BookingFunctionsService } from '@modules/booking';
import { formatPriceOre } from '../../core/helpers/format-price';

@Component({
  selector: 'app-booking-detail',
  imports: [RouterModule],
  templateUrl: './booking-detail.component.html',
  styleUrl: './booking-detail.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BookingDetailComponent implements OnInit {
  readonly formatOre = formatPriceOre;
  private readonly route = inject(ActivatedRoute);
  private readonly bookingFunctions = inject(BookingFunctionsService);

  readonly loading = signal(true);
  readonly error = signal('');
  readonly booking = signal<Booking | null>(null);
  readonly isConfirmation = signal(false);
  private readonly heading = viewChild<ElementRef<HTMLHeadingElement>>('heading');
  private readonly focusConfirmation = effect(() => {
    if (this.isConfirmation()) {
      this.heading()?.nativeElement.focus();
    }
  });

  readonly canCancel = computed(() =>
    ['pending', 'confirmed', 'awaiting_contract', 'awaiting_guardian'].includes(
      this.booking()?.status ?? 'confirmed',
    ),
  );

  async ngOnInit(): Promise<void> {
    this.isConfirmation.set(this.route.snapshot.url.some((segment) => segment.path === 'confirmation'));
    const id = this.route.snapshot.paramMap.get('id');
    if (!id) {
      this.error.set('Bookingreferencen mangler.');
      this.loading.set(false);
      return;
    }
    try {
      const bookings = await this.bookingFunctions.getBookings();
      this.booking.set(bookings.find((item) => item.id === id) ?? null);
      if (!this.booking()) {
        this.error.set(this.isConfirmation()
          ? 'Bookingen kunne ikke findes. Kontrollér din konto, før du forsøger at booke igen.'
          : 'Bookingen blev ikke fundet.');
      }
    } catch (error) {
      this.error.set(this.isConfirmation()
        ? 'Bookingen kunne ikke hentes. Kontrollér din konto, før du forsøger at booke igen.'
        : error instanceof Error ? error.message : 'Bookingen kunne ikke hentes.');
    } finally {
      this.loading.set(false);
    }
  }

  async cancel(): Promise<void> {
    const booking = this.booking();
    if (!booking) return;
    const preview = await this.bookingFunctions.calculateCancellationFee(booking.id);
    const feeText = preview.feeOre > 0
      ? `Der beregnes et gebyr på ${(preview.feeOre / 100).toLocaleString('da-DK')} kr.`
      : 'Der beregnes ikke afbudsgebyr.';
    if (!confirm(`Bekræft aflysning?\n\n${feeText}`)) return;
    const result = await this.bookingFunctions.cancelBooking(booking.id, crypto.randomUUID());
    this.booking.set({ ...booking, status: 'cancelled', cancellationFeeOre: result.feeOre });
  }

  formatDate(date: string): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
    return match ? `${match[3]}-${match[2]}-${match[1]}` : date;
  }

  bookingStatusLabel(status: Booking['status']): string {
    const labels: Record<NonNullable<Booking['status']>, string> = {
      pending: 'Afventer',
      awaiting_contract: 'Afventer aftale',
      awaiting_guardian: 'Afventer værge',
      confirmed: 'Bekræftet',
      completed: 'Afsluttet',
      cancelled: 'Aflyst',
      no_show: 'Udeblevet',
      expired: 'Udløbet',
    };
    return status ? labels[status] : 'Ikke registreret';
  }

  paymentStatusLabel(status: Booking['paymentStatus']): string {
    const labels: Record<NonNullable<Booking['paymentStatus']>, string> = {
      pending: 'Afventer',
      paid: 'Betalt',
      refunded: 'Refunderet',
      not_applicable: 'Ikke relevant',
    };
    return status ? labels[status] : 'Ikke registreret';
  }
}
