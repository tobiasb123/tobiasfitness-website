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
  contractId?: string;
  contractDraft?: { startDate: string; endDate: string };
  linkedBookingStatus?: 'confirmed' | 'cancelled' | 'other' | 'unavailable';
  priceSnapshot: CustomerProgramPriceSnapshot;
  status: 'pending';
  kind: 'quote-draft-v1';
  priceStatus: 'proposed';
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerPendingProgramSummary {
  id: string;
  serviceName: string;
  months: number;
  sessionsPerWeek: number;
  sessions: number;
  firstBookingId: string;
  firstBookingStatus: 'confirmed' | 'cancelled' | 'other';
  contractId?: string;
}

export interface CustomerPendingProgramsResponse {
  customerId: string;
  programs: CustomerPendingProgramSummary[];
}
