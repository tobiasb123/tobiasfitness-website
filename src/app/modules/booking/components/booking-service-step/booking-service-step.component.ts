import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import {
  isSpecialMeetingService as isSpecialMeetingServiceName,
  SPECIAL_MEETING_DESCRIPTION_MAX_LENGTH,
} from '@models/booking/booking-service';
import { Service } from '@models/booking/interfaces';
import { ProgramPrice } from '@models/booking/program-price';
import { LoadingSpinnerComponent } from '../../../core/components/loading-spinner/loading-spinner.component';
import { formatPriceOre } from '../../../core/helpers/format-price';

@Component({
  selector: 'app-booking-service-step',
  imports: [LoadingSpinnerComponent, ReactiveFormsModule],
  templateUrl: './booking-service-step.component.html',
  styleUrl: './booking-service-step.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BookingServiceStepComponent {
  readonly formatOre = formatPriceOre;
  services = input<Service[]>([]);
  loading = input(false);
  error = input('');
  active = input(false);
  selectedService = input<Service | null>(null);
  descriptionControl = input.required<FormControl<string | null>>();
  bookingKindControl = input.required<FormControl<'program' | 'single'>>();
  programStartControl = input.required<FormControl<string>>();
  programMonthsControl = input.required<FormControl<number>>();
  sessionsPerWeekControl = input.required<FormControl<number>>();
  programEstimate = input<ProgramPrice | null>(null);

  serviceSelected = output<Service>();
  nextRequested = output<void>();

  isSpecialMeetingService = isSpecialMeetingServiceName;
  descriptionMaxLength = SPECIAL_MEETING_DESCRIPTION_MAX_LENGTH;

  isSelected(service: Service): boolean {
    return (
      this.selectedService()?.id === service.id && this.selectedService()?.title === service.title
    );
  }

  discountedPrice(service: Service): string | null {
    const discountPercent = service.discountPercent ?? 0;
    const originalPrice = Number(service.price.replace(/\D/g, ''));
    if (discountPercent <= 0 || !Number.isFinite(originalPrice) || originalPrice <= 0) {
      return null;
    }

    return new Intl.NumberFormat('da-DK', {
      style: 'currency',
      currency: 'DKK',
      maximumFractionDigits: 0,
    }).format(Math.round((originalPrice * (100 - discountPercent)) / 100));
  }

  selectService(service: Service): void {
    this.serviceSelected.emit(service);
  }

  onNext(): void {
    this.nextRequested.emit();
  }
}
