import { inject, Injectable } from '@angular/core';
import { FirebaseService } from '@modules/firebase';

export interface ContractSummary {
  id: string;
  customerId: string;
  status: 'draft' | 'pending' | 'signed' | 'superseded' | 'cancelled' | 'awaiting_guardian';
  templateVersion: string;
  acceptedDocumentText: string;
  sha256: string;
  pdfStoragePath?: string;
  pdfSha256?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ConsentSummary {
  id: string;
  type: 'health' | 'image_video' | 'guardian' | 'start_before_cooling_off';
  status: 'granted' | 'revoked';
  grantedAt?: string;
  revokedAt?: string;
  details: Record<string, unknown>;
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
  }): Promise<{ id: string; status: 'signed'; pdfSha256: string }> {
    return this.firebase.httpPost<typeof input, { id: string; status: 'signed'; pdfSha256: string }>(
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

  revokeConsent(consentId: string): Promise<{ id: string; status: 'revoked' }> {
    return this.firebase.httpPost<{ consentId: string }, { id: string; status: 'revoked' }>(
      'contracts-revokeConsent',
      { consentId },
    );
  }

  getMyConsents(): Promise<ConsentSummary[]> {
    return this.firebase.httpGet<ConsentSummary[]>('contracts-getMyConsents');
  }

  getContractDownloadUrl(contractId: string): Promise<{ url: string; expiresAt: string }> {
    return this.firebase.httpPost<{ contractId: string }, { url: string; expiresAt: string }>(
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
    hasAuthority: boolean;
    payer: string;
  }): Promise<{ id: string; status: 'pending'; expiresAt: string }> {
    return this.firebase.httpPost<typeof input, { id: string; status: 'pending'; expiresAt: string }>(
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
  }> {
    return this.firebase.httpPost('contracts-getGuardianContract', { token });
  }

  signGuardianContract(input: {
    invitationId: string;
    token: string;
    fullName: string;
  }): Promise<{ status: 'signed' }> {
    return this.firebase.httpPost<typeof input, { status: 'signed' }>(
      'contracts-signGuardianContract',
      input,
    );
  }
}
