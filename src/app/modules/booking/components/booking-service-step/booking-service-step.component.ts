import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { NgOptimizedImage } from '@angular/common';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import {
  isSpecialMeetingService as isSpecialMeetingServiceName,
  SPECIAL_MEETING_DESCRIPTION_MAX_LENGTH,
  SPECIAL_MEETING_SERVICE,
} from '@models/booking/booking-service';
import { Service } from '@models/booking/interfaces';
import { ProgramPrice } from '@models/booking/program-price';
import { LoadingSpinnerComponent } from '../../../core/components/loading-spinner/loading-spinner.component';
import { formatPriceOre } from '../../../core/helpers/format-price';

const NO_SERVICE_SELECTED: Service = {
  id: '',
  title: 'Ingen service',
  price: 'Pris: 0kr',
  time: 'Tid: 0',
  description: '',
  image: '',
};

@Component({
  selector: 'app-booking-service-step',
  imports: [LoadingSpinnerComponent, NgOptimizedImage, ReactiveFormsModule],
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
  programMonthsControl = input.required<FormControl<number>>();
  sessionsPerWeekControl = input.required<FormControl<number>>();
  programEstimate = input<ProgramPrice | null>(null);

  serviceSelected = output<Service>();
  nextRequested = output<void>();

  overviewService = computed(() => this.selectedService() ?? NO_SERVICE_SELECTED);
  isSpecialMeetingService = isSpecialMeetingServiceName;
  descriptionMaxLength = SPECIAL_MEETING_DESCRIPTION_MAX_LENGTH;
  specialMeetingService = SPECIAL_MEETING_SERVICE;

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
