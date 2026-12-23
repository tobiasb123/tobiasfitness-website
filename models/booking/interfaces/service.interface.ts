export interface Service {
  id: string;
  title: string;
  price: string;
  time: string;
  image: string;
  description: string;
  discountPercent?: number;
  serviceType?: 'physical' | 'online' | 'meeting';
  durationMinutes?: number;
  programDurationMonths?: number;
  includedSessions?: number;
  paymentType?: 'monthly' | 'one_time';
  location?: string;
  active?: boolean;
  requiresContract?: boolean;
  contractTemplateId?: string;
  requiresScheduling?: boolean;
  monthlyPriceOre?: number;
  oneTimePriceOre?: number;
  cancellationFeePercentage?: number;
}
