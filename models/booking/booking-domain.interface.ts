export type TrainingProgramStatus = 'pending' | 'active' | 'paused' | 'completed' | 'cancelled';
export type SessionCreditStatus = 'available' | 'reserved' | 'completed';
export type ContractStatus =
  | 'draft'
  | 'test_signing'
  | 'test_signed'
  | 'test_awaiting_guardian'
  | 'test_guardian_signed'
  | 'pending'
  | 'awaiting_guardian'
  | 'signed'
  | 'superseded'
  | 'cancelled';
export type ConsentStatus =
  | 'granted'
  | 'revoked'
  | 'test_granted'
  | 'test_declined'
  | 'test_revoked';
export type PaymentStatus = 'pending' | 'partially_paid' | 'paid' | 'overdue' | 'cancelled' | 'refunded';
export type FeeStatus = 'pending' | 'attached' | 'paid' | 'waived' | 'cancelled';
export type RefundStatus = 'requested' | 'approved' | 'paid' | 'rejected' | 'cancelled';

export interface TrainingProgram {
  id: string;
  customerId: string;
  serviceId: string;
  contractId?: string;
  startDate: string;
  endDate: string;
  monthlyPriceOre: number;
  totalPriceOre: number;
  includedSessions: number;
  paidSessions: number;
  reservedSessions: number;
  completedSessions: number;
  remainingSessions: number;
  satisfactionGuaranteeStatus: 'not_started' | 'active' | 'expired' | 'used';
  status: TrainingProgramStatus;
  pause?: TrainingProgramPause;
  createdAt: string;
  updatedAt: string;
}

export interface TrainingProgramPause {
  startDate: string;
  expectedEndDate?: string;
  reason: string;
  paymentTerms: string;
  endDateChangedTo?: string;
  createdBy: string;
  createdAt: string;
}

export interface SessionCredit {
  id: string;
  trainingProgramId: string;
  customerId: string;
  bookingId?: string;
  status: SessionCreditStatus;
  reason: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ContractTemplate {
  id: string;
  version: string;
  status: 'draft' | 'active' | 'archived';
  title: string;
  acceptedDocumentText: string;
  sha256: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

export interface Contract {
  id: string;
  customerId: string;
  bookingId?: string;
  trainingProgramId?: string;
  templateId: string;
  templateVersion: string;
  status: ContractStatus;
  acceptedDocumentText: string;
  sha256: string;
  testOnly?: boolean;
  pdfStoragePath?: string;
  pdfSha256?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ContractAuditEvent {
  type?: string;
  status?: string;
  at: string;
  uid?: string;
  source?: string;
}

export interface ContractSignature {
  id: string;
  contractId: string;
  customerId: string;
  bookingId?: string;
  trainingProgramId?: string;
  templateVersion?: string;
  acceptedDocumentText?: string;
  idempotencyKey?: string;
  testOnly?: boolean;
  consentChoices?: { health: 'granted' | 'declined' };
  signerUid?: string;
  signerRole: 'customer' | 'guardian';
  fullName: string;
  verifiedEmail: string;
  authenticationMethod: string;
  signedAt: string;
  documentSha256: string;
  status: 'signed' | 'test_pending_pdf' | 'test_signed';
  history?: ContractAuditEvent[];
}

export interface ContractInvitation {
  id: string;
  contractId: string;
  customerId: string;
  guardianUid?: string;
  guardianEmail: string;
  role: 'guardian';
  tokenHash: string;
  expiresAt: string;
  status: 'pending' | 'signed' | 'expired' | 'cancelled' | 'test_pending' | 'test_signed';
  createdAt: string;
}

export interface TestHealthConsentAssessmentRecord {
  id: string;
  outcome: 'can_proceed' | 'cannot_proceed';
  consentStatus: 'test_declined' | 'test_revoked';
  consentDecisionAt: string;
  assessedAt: string;
  assessedBy: string;
}

export interface Consent {
  id: string;
  customerId: string;
  contractId?: string;
  type: 'health' | 'image_video' | 'guardian' | 'start_before_cooling_off';
  status: ConsentStatus;
  testOnly?: boolean;
  testMinorRole?: 'customer' | 'guardian';
  actorUid?: string;
  grantedAt?: string;
  decidedAt?: string;
  revokedAt?: string;
  details: Record<string, unknown>;
  history?: ContractAuditEvent[];
  testAssessment?: TestHealthConsentAssessmentRecord;
  testAssessmentHistory?: TestHealthConsentAssessmentRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface Payment {
  id: string;
  customerId: string;
  trainingProgramId: string;
  period: string;
  baseAmountOre: number;
  feeAmountOre: number;
  adjustmentOre: number;
  totalAmountOre: number;
  paidAmountOre: number;
  status: PaymentStatus;
  paidAt?: string;
  paymentReference?: string;
  internalNotes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Fee {
  id: string;
  customerId: string;
  bookingId: string;
  trainingProgramId: string;
  type: 'cancellation' | 'no_show';
  originalSessionPriceOre: number;
  percentage: number;
  amountOre: number;
  reason: string;
  status: FeeStatus;
  nextPaymentId?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface RefundRequest {
  id: string;
  customerId: string;
  trainingProgramId: string;
  requestedAt: string;
  reason: string;
  guaranteeStatus: 'active' | 'expired';
  expectedAmountOre: number;
  finalAmountOre?: number;
  deadlineAt: string;
  status: RefundStatus;
  refundedAt?: string;
  handledBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BookingReservation {
  id: string;
  customerId: string;
  date: string;
  startTime: string;
  endTime: string;
  status: 'active' | 'expired' | 'consumed' | 'released';
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProgramExtension {
  id: string;
  trainingProgramId: string;
  customerId: string;
  previousEndDate: string;
  newEndDate: string;
  previousMonthlyPriceOre: number;
  newMonthlyPriceOre: number;
  addedSessions: number;
  requiresNewContract: boolean;
  contractId?: string;
  customerAcceptanceId?: string;
  createdBy: string;
  createdAt: string;
  reason: string;
}

export interface CalendarEvent {
  id: string;
  bookingId: string;
  googleCalendarEventId: string;
  status: 'pending' | 'synced' | 'failed' | 'cancelled';
  lastSyncAt?: string;
  error?: string;
  createdAt: string;
  updatedAt: string;
}
