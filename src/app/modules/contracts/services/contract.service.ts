import { inject, Injectable } from '@angular/core';
import { FirebaseService } from '@modules/firebase';

export interface ContractSummary {
  id: string;
  customerId: string;
  status: 'draft' | 'test_signing' | 'test_signed' | 'test_awaiting_guardian' | 'test_guardian_signed' |
    'pending' | 'signed' | 'superseded' | 'cancelled' | 'awaiting_guardian';
  templateVersion: string;
  acceptedDocumentText: string;
  sha256: string;
  testSigningAvailable?: boolean;
  guardianTestAvailable?: boolean;
  adminApproved?: boolean;
  guardianTestArchiveAvailable?: boolean;
  testOnly?: boolean;
  testSigningAttempt?: { fullName: string; healthConsent: 'granted' | 'declined' };
  pdfStoragePath?: string;
  pdfSha256?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ConsentSummary {
  id: string;
  contractId?: string;
  testMinorRole?: 'customer' | 'guardian';
  type: 'health' | 'image_video' | 'guardian' | 'start_before_cooling_off';
  status: 'granted' | 'revoked' | 'test_granted' | 'test_declined' | 'test_revoked';
  grantedAt?: string;
  decidedAt?: string;
  revokedAt?: string;
  details: Record<string, unknown>;
}

export type MinorTestChoice = 'test_granted' | 'test_declined' | 'test_revoked' | 'not_decided';
export interface GuardianTestHealthChoice {
  contractId: string;
  contractStatus: 'test_guardian_signed' | 'superseded';
  status: MinorTestChoice;
}

@Injectable({ providedIn: 'root' })
export class ContractService {
  private readonly firebase = inject(FirebaseService);

  getMyContracts(): Promise<ContractSummary[]> {
    return this.firebase.httpGet<ContractSummary[]>('contracts-getMyContracts');
  }

  createContract(input: {
    bookingId?: string;
    trainingProgramId?: string;
    startDate: string;
    endDate: string;
    monthlyPriceOre: number;
    totalPriceOre: number;
    includedSessions: number;
    programName: string;
  }): Promise<ContractSummary> {
    return this.firebase.httpPost<typeof input, ContractSummary>(
      'contracts-createContract',
      input,
    );
  }

  signContract(input: {
    contractId: string;
    fullName: string;
    accepted: boolean;
    idempotencyKey: string;
    consents: { health: 'granted' | 'declined' };
  }): Promise<{ id: string; status: 'test_signed'; pdfSha256: string }> {
    return this.firebase.httpPost<typeof input, { id: string; status: 'test_signed'; pdfSha256: string }>(
      'contracts-signContract',
      input,
    );
  }

  registerConsent(input: {
    contractId?: string;
    type: ConsentSummary['type'];
    granted: boolean;
    details?: Record<string, unknown>;
  }): Promise<{ id: string; status: 'granted'; type: ConsentSummary['type'] }> {
    return this.firebase.httpPost<typeof input, { id: string; status: 'granted'; type: ConsentSummary['type'] }>(
      'contracts-registerConsent',
      input,
    );
  }

  revokeConsent(consentId: string): Promise<{ id: string; status: 'revoked' | 'test_revoked' }> {
    return this.firebase.httpPost<{ consentId: string }, { id: string; status: 'revoked' | 'test_revoked' }>(
      'contracts-revokeConsent',
      { consentId },
    );
  }

  getMyConsents(): Promise<ConsentSummary[]> {
    return this.firebase.httpGet<ConsentSummary[]>('contracts-getMyConsents');
  }

  recordMinorTestHealthChoice(
    contractId: string,
    role: 'customer' | 'guardian',
    choice: 'granted' | 'declined' | 'revoked',
  ): Promise<{ id: string; status: MinorTestChoice }> {
    return this.firebase.httpPost('contracts-recordMinorTestHealthChoice', { contractId, role, choice });
  }

  getMyGuardianTestHealthChoices(): Promise<GuardianTestHealthChoice[]> {
    return this.firebase.httpGet('contracts-getMyGuardianTestHealthChoices');
  }

  getContractDownloadUrl(contractId: string): Promise<{ url: string; expiresAt?: string }> {
    return this.firebase.httpPost<{ contractId: string }, { url: string; expiresAt?: string }>(
      'contracts-getContractDownloadUrl',
      { contractId },
    );
  }

  createGuardianInvitation(input: {
    contractId: string;
    guardianName: string;
    guardianEmail: string;
    guardianPhone: string;
    relation: string;
    payer: 'guardian' | 'customer';
  }): Promise<{ id: string; status: 'test_pending'; expiresAt: string }> {
    return this.firebase.httpPost<typeof input, { id: string; status: 'test_pending'; expiresAt: string }>(
      'contracts-createGuardianInvitation',
      input,
    );
  }

  getGuardianContract(token: string): Promise<{
    invitationId: string;
    contractId: string;
    guardianName: string;
    guardianEmail: string;
    contractText: string;
    testSigningAvailable?: boolean;
    relation?: string;
    payer?: 'guardian' | 'customer';
  }> {
    return this.firebase.httpPost('contracts-getGuardianContract', { token });
  }

  signGuardianContract(input: {
    invitationId: string;
    token: string;
    fullName: string;
    accepted: boolean;
    hasAuthority: boolean;
  }): Promise<{ status: 'test_signed'; pdfSha256: string }> {
    return this.firebase.httpPost<typeof input, { status: 'test_signed'; pdfSha256: string }>(
      'contracts-signGuardianContract',
      input,
    );
  }

  archiveGuardianTestContract(contractId: string): Promise<{ status: 'test_signed'; pdfSha256: string }> {
    return this.firebase.httpPost('contracts-archiveGuardianTestContract', { contractId });
  }
}
