export interface CustomerProgramPriceSnapshot {
  months: number;
  sessionsPerWeek: number;
  sessions: number;
  basePriceOre: number;
  discountBasisPoints: number;
  discountOre: number;
  lengthDiscountBasisPoints?: number;
  lengthDiscountOre: number;
  totalPriceOre: number;
  hourlyPriceOre: number;
  monthlyPaymentsOre: number[];
}

export interface PendingCustomerProgram {
  id: string;
  customerId: string;
  serviceId: string;
  serviceName: string;
  firstBookingId: string;
  quoteId: string;
  priceSnapshot: CustomerProgramPriceSnapshot;
  status: 'pending';
  kind: 'quote-draft-v1';
  priceStatus: 'proposed';
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}
