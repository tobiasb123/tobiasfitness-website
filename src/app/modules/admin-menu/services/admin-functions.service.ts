import { inject, Injectable } from '@angular/core';
import { UserProfile } from '@models/auth/interfaces';
import { Booking, BookingAvailability, TimePeriod } from '@models/booking/interfaces';
import { FirebaseService } from '@modules/firebase';
import { ProgramPriceQuote } from '@models/booking/program-price';
import { PendingCustomerProgram, TestHealthAssessmentOutcome, TestHealthConsentAssessment } from '@models/booking/customer-program';

@Injectable({
  providedIn: 'root',
})
export class AdminFunctionsService {
  private firbaseService = inject(FirebaseService);

  public async getPriceQuotes(): Promise<ProgramPriceQuote[]> {
    return this.firbaseService.httpGet('pricing-getQuotes');
  }

  public async createPriceQuote(request: {
    customerId: string;
    months: number;
    sessionsPerWeek: number;
    discountBasisPoints: number;
  }): Promise<ProgramPriceQuote> {
    return this.firbaseService.httpPost('pricing-createQuote', request);
  }

  public async getPendingPrograms(): Promise<PendingCustomerProgram[]> {
    return this.firbaseService.httpGet('customerPrograms-getPendingPrograms');
  }

  public async reviseProgramDraft(request: {
    trainingProgramId: string; contractId: string; startDate: string; months: number;
    sessionsPerWeek: number; discountBasisPoints: number;
  }): Promise<{ id: string; contractId: string }> {
    return this.firbaseService.httpPost('customerPrograms-reviseProgramDraft', request);
  }

  public async approveProgramDraft(trainingProgramId: string, contractId: string): Promise<void> {
    await this.firbaseService.httpPost('customerPrograms-approveProgramDraft', { trainingProgramId, contractId });
  }

  public async assessTestHealthConsent(
    trainingProgramId: string,
    consentRevision: string,
    outcome: TestHealthAssessmentOutcome,
  ): Promise<TestHealthConsentAssessment> {
    return this.firbaseService.httpPost('customerPrograms-assessTestHealthConsent', {
      trainingProgramId, consentRevision, outcome,
    });
  }

  public async reviewPendingProgramBooking(
    trainingProgramId: string,
    note: string,
  ): Promise<Pick<PendingCustomerProgram, 'id' | 'bookingReviewRequired' | 'bookingReview'>> {
    return this.firbaseService.httpPost('customerPrograms-reviewPendingProgramBooking', {
      trainingProgramId, note,
    });
  }

  public async replaceCancelledProgramBooking(
    trainingProgramId: string,
    bookingId: string,
  ): Promise<{
    id: string;
    firstBookingId: string;
    bookingReviewRequired: true;
    bookingReview: PendingCustomerProgram['bookingReview'];
    supersededContractId?: string;
    contractId?: string;
  }> {
    return this.firbaseService.httpPost('customerPrograms-replaceCancelledProgramBooking', {
      trainingProgramId, bookingId,
    });
  }

  public async createPendingProgram(request: {
    quoteId: string;
    bookingId: string;
  }): Promise<PendingCustomerProgram> {
    return this.firbaseService.httpPost('customerPrograms-createPendingProgram', request);
  }

  public async createProgramContractDraft(request: {
    trainingProgramId: string;
    startDate: string;
    endDate: string;
    replacesContractId?: string;
  }): Promise<{ id: string }> {
    return this.firbaseService.httpPost('contracts-createProgramContractDraft', request);
  }

  public async getFees(): Promise<Array<Record<string, unknown> & { id: string }>> {
    return this.firbaseService.httpGet('fees-getFees');
  }

  public async createFee(request: {
    customerId: string;
    bookingId: string;
    trainingProgramId: string;
    type: 'cancellation' | 'no_show';
    originalSessionPriceOre: number;
    percentage: number;
    reason: string;
  }): Promise<{ id: string; amountOre: number; status: 'pending' }> {
    return this.firbaseService.httpPost('fees-createFee', request);
  }

  public async waiveFee(feeId: string, reason: string): Promise<{ id: string; status: 'waived' }> {
    return this.firbaseService.httpPost('fees-waiveFee', { feeId, reason });
  }

  public async getPayments(): Promise<Array<Record<string, unknown> & { id: string }>> {
    return this.firbaseService.httpGet('fees-getPayments');
  }

  public async createPayment(request: {
    customerId: string;
    trainingProgramId: string;
    period: string;
    baseAmountOre: number;
  }): Promise<{ id: string; status: 'pending'; totalAmountOre: number }> {
    return this.firbaseService.httpPost('fees-createPayment', request);
  }

  public async attachFeesToPayment(
    paymentId: string,
    feeIds: string[],
  ): Promise<{ id: string; attachedFeeCount: number; feeAmountOre: number }> {
    return this.firbaseService.httpPost('fees-attachFeesToPayment', { paymentId, feeIds });
  }

  public async markPaymentPaid(request: {
    paymentId: string;
    paidAmountOre: number;
    paymentReference?: string;
  }): Promise<{ id: string; paidAmountOre: number; status: 'pending' | 'partially_paid' | 'paid' }> {
    return this.firbaseService.httpPost('fees-markPaymentPaid', request);
  }

  public async getUsers(): Promise<UserProfile[]> {
    return this.firbaseService.httpGet<UserProfile[]>('admin-getUsers');
  }

  public async updateUserProfile(profile: UserProfile): Promise<UserProfile> {
    return this.firbaseService.httpPost<UserProfile, UserProfile>('admin-updateUserProfile', profile);
  }

  public async deleteBooking(id: string): Promise<{ success: boolean }> {
    return this.firbaseService.httpPost<string, { success: boolean }>('admin-deleteBooking', id);
  }

  public async editBooking(booking: Booking): Promise<{ success: boolean }> {
    return this.firbaseService.httpPost<Booking, { success: boolean }>(
      'admin-editBooking',
      booking,
    );
  }

  public async setBookingAvailability(
    availability: BookingAvailability,
  ): Promise<{ success: boolean }> {
    return this.firbaseService.httpPost<BookingAvailability, { success: boolean }>(
      'admin-setBookingAvailability',
      availability,
    );
  }

  public async createCalendarBooking(request: {
    uid: string;
    date: string;
    start: string;
    durationMinutes: number;
    serviceId: string;
  }): Promise<{ booking: Booking; notificationSent: boolean }> {
    return this.firbaseService.httpPost('admin-createCalendarBooking', request);
  }

  public async rescheduleCalendarBooking(
    booking: Booking,
    date: string,
    timePeriod: TimePeriod,
  ): Promise<{ booking: Booking; notificationSent: boolean }> {
    return this.firbaseService.httpPost('admin-rescheduleCalendarBooking', {
      id: booking.id,
      expected: { date: booking.date, timePeriod: booking.timePeriod },
      date,
      timePeriod,
    });
  }

  public async cancelCalendarBooking(booking: Booking): Promise<{ notificationSent: boolean }> {
    return this.firbaseService.httpPost('admin-cancelCalendarBooking', {
      id: booking.id,
      expected: { date: booking.date, timePeriod: booking.timePeriod },
    });
  }
}
