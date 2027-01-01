import { TimePeriod } from './time-period.interface';
import { ProgramPrice, ProgramSelection } from '../program-price';

export interface BookingBase {
  uid: string;
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber: string;
  date: string;
  timePeriod: TimePeriod;
  service: string;
  serviceId?: string;
  bookingKind?: 'program' | 'single';
  programStartDate?: string;
  singlePriceOre?: number;
  programSelection?: ProgramSelection;
  priceEstimate?: ProgramPrice;
  serviceDescription?: string;
  status?: BookingStatus;
  testGuardianPending?: boolean;
  testGuardianContractId?: string;
  trainingProgramId?: string;
  contractId?: string;
  paymentStatus?: BookingPaymentStatus;
  cancellationFeeOre?: number;
  googleCalendarEventId?: string;
  snapshot?: BookingServiceSnapshot;
  reservationId?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type BookingStatus =
  | 'pending'
  | 'awaiting_contract'
  | 'awaiting_guardian'
  | 'confirmed'
  | 'completed'
  | 'cancelled'
  | 'no_show'
  | 'expired';

export type BookingPaymentStatus = 'pending' | 'paid' | 'refunded' | 'not_applicable';

export interface BookingServiceSnapshot {
  serviceId: string;
  name: string;
  description: string;
  priceOre: number;
  durationMinutes: number;
  location: string;
  cancellationPolicy: string;
  acceptedAt: string;
}
