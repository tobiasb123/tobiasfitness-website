import { inject, Injectable } from '@angular/core';
import { UserProfile } from '@models/auth/interfaces';
import { Booking, BookingAvailability, TimePeriod } from '@models/booking/interfaces';
import { FirebaseService } from '@modules/firebase';

@Injectable({
  providedIn: 'root',
})
export class AdminFunctionsService {
  private firbaseService = inject(FirebaseService);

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
