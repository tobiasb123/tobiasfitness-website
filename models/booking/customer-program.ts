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
  testContractStatus?: TestContractStatus;
  testGuardianPending?: boolean;
  testHealthConsentStatus?: TestHealthConsentStatus;
  testHealthConsentRevision?: string;
  testHealthConsentAssessment?: TestHealthConsentAssessment;
  linkedBookingStatus?: 'confirmed' | 'awaiting_guardian' | 'cancelled' | 'other' | 'unavailable';
  bookingReviewRequired?: boolean;
  bookingReview?: PendingProgramBookingReview;
  priceSnapshot: CustomerProgramPriceSnapshot;
  status: 'pending';
  kind: 'quote-draft-v1';
  priceStatus: 'proposed';
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type TestContractStatus = 'test_signing' | 'test_signed' | 'test_awaiting_guardian' | 'test_guardian_signed';
export type TestHealthConsentStatus = 'test_granted' | 'test_declined' | 'test_revoked' | 'unavailable';
export type TestHealthAssessmentOutcome = 'can_proceed' | 'cannot_proceed';
export interface TestHealthConsentAssessment {
  outcome: TestHealthAssessmentOutcome;
  assessedAt: string;
}

export type PendingProgramBookingReviewReason =
  | 'first_booking_cancelled' | 'first_booking_rescheduled' | 'first_booking_replaced';

export interface PendingProgramBookingReview {
  reason: PendingProgramBookingReviewReason;
  bookingId: string;
  at: string;
  reviewedAt?: string;
  reviewedBy?: string;
  reviewNote?: string;
  replacedBookingId?: string;
  replacementBookingId?: string;
}

export interface CustomerPendingProgramSummary {
  id: string;
  serviceName: string;
  months: number;
  sessionsPerWeek: number;
  sessions: number;
  firstBookingId: string;
  firstBookingStatus: 'confirmed' | 'awaiting_guardian' | 'cancelled' | 'other';
  bookingReviewRequired?: boolean;
  bookingReviewReason?: PendingProgramBookingReviewReason;
  contractId?: string;
  testContractStatus?: TestContractStatus;
  testHealthConsentStatus?: TestHealthConsentStatus;
  testHealthConsentAssessment?: TestHealthConsentAssessment;
}

export interface CustomerPendingProgramsResponse {
  customerId: string;
  programs: CustomerPendingProgramSummary[];
}
