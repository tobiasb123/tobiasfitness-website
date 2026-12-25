import { inject, Injectable } from '@angular/core';
import {
  BookedSlot,
  Booking,
  BookingBase,
  BookingAvailability,
  CancelBookingRequest,
  RescheduleBookingRequest,
  Service,
  TimePeriod,
} from '@models/booking/interfaces';
import { FirebaseService } from '@modules/firebase';

export type BookingCreationResult = Booking & { notificationWarning?: string };
export type BookingCreationRequest = BookingBase & { expectedPriceOre?: number };

@Injectable({
  providedIn: 'root',
})
export class BookingFunctionsService {
  private firbaseService = inject(FirebaseService);

  public async getBookings(): Promise<Booking[]> {
    return this.firbaseService.httpGet<Booking[]>('booking-getBookings');
  }

  public async getBookingAvailability(): Promise<BookingAvailability> {
    return this.firbaseService.httpGetPublic<BookingAvailability>('booking-getAvailability');
  }

  public async getBookedSlots(): Promise<BookedSlot[]> {
    return this.firbaseService.httpGetPublic<BookedSlot[]>('booking-getBookedSlots');
  }

  public async newBooking(booking: BookingCreationRequest): Promise<BookingCreationResult> {
    return this.firbaseService.httpPost<BookingCreationRequest, BookingCreationResult>('booking-newBooking', booking);
  }

  public async reserveBookingSlot(
    date: string,
    timePeriod: TimePeriod,
  ): Promise<{ id: string; expiresAt: string }> {
    return this.firbaseService.httpPost<
      { date: string; timePeriod: TimePeriod },
      { id: string; expiresAt: string }
    >('booking-reserveBookingSlot', { date, timePeriod });
  }

  public async releaseBookingReservation(id: string): Promise<{ id: string; success: boolean }> {
    return this.firbaseService.httpPost<{ id: string }, { id: string; success: boolean }>(
      'booking-releaseBookingReservation',
      { id },
    );
  }

  public async getServices(): Promise<Service[]> {
    return this.firbaseService.httpGet<Service[]>('booking-getServices');
  }

  public async createService(service: Service): Promise<Service> {
    return this.firbaseService.httpPost<Service, Service>('booking-createService', service);
  }

  public async updateService(service: Service): Promise<Service> {
    return this.firbaseService.httpPost<Service, Service>('booking-updateService', service);
  }

  public async deleteService(id: string): Promise<{ id: string }> {
    return this.firbaseService.httpPost<{ id: string }, { id: string }>('booking-deleteService', {
      id,
    });
  }

  public async cancelBooking(
    bookingId: string,
    idempotencyKey: string,
  ): Promise<{ id: string; status: 'cancelled'; feeOre: number }> {
    return this.firbaseService.httpPost<
      { bookingId: string; confirmed: true; idempotencyKey: string },
      { id: string; status: 'cancelled'; feeOre: number }
    >('booking-cancelBooking', { bookingId, confirmed: true, idempotencyKey });
  }

  public async calculateCancellationFee(
    bookingId: string,
  ): Promise<{
    feeOre: number;
    hoursUntilStart: number;
    thresholdHours: number;
    bookingDate: string;
    bookingTimePeriod: TimePeriod;
  }> {
    return this.firbaseService.httpPost<
      { bookingId: string },
      {
        feeOre: number;
        hoursUntilStart: number;
        thresholdHours: number;
        bookingDate: string;
        bookingTimePeriod: TimePeriod;
      }
    >('booking-calculateCancellationFee', { bookingId });
  }

  public async rescheduleBooking(
    bookingId: string,
    requestedDate: string,
    requestedTime: string,
    expectedBooking: { date: string; timePeriod: TimePeriod },
  ): Promise<{
    id: string;
    date: string;
    timePeriod: TimePeriod;
    feeOre: number;
    notificationWarning?: string;
  }> {
    return this.firbaseService.httpPost<
      {
        bookingId: string;
        requestedDate: string;
        requestedTime: string;
        confirmed: true;
        expectedBooking: { date: string; timePeriod: TimePeriod };
      },
      {
        id: string;
        date: string;
        timePeriod: TimePeriod;
        feeOre: number;
        notificationWarning?: string;
      }
    >('booking-rescheduleBooking', {
      bookingId,
      requestedDate,
      requestedTime,
      confirmed: true,
      expectedBooking,
    });
  }

  public async sendRescheduleMail(
    request: RescheduleBookingRequest,
  ): Promise<{ success: boolean }> {
    return this.firbaseService.httpPost<RescheduleBookingRequest, { success: boolean }>(
      'booking-sendRescheduleMail',
      request,
    );
  }

  public async sendCancellationMail(request: CancelBookingRequest): Promise<{ success: boolean }> {
    return this.firbaseService.httpPost<CancelBookingRequest, { success: boolean }>(
      'booking-sendCancellationMail',
      request,
    );
  }

  public async getMyFees(): Promise<Array<Record<string, unknown> & { id: string }>> {
    return this.firbaseService.httpGet('fees-getMyFees');
  }

  public async getMyPayments(): Promise<Array<Record<string, unknown> & { id: string }>> {
    return this.firbaseService.httpGet('fees-getMyPayments');
  }
}
