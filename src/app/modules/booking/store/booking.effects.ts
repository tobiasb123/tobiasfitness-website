import { inject, Injectable } from '@angular/core';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import { FirebaseError } from 'firebase/app';
import { catchError, exhaustMap, map, of } from 'rxjs';
import { BookingFunctionsService } from '../services/booking-functions/booking-functions.service';
import {
  loadBookingsAction,
  loadBookingsFailAction,
  loadBookingSuccessAction,
} from './booking.actions';

@Injectable()
export class BookingEffects {
  private actions = inject(Actions);
  private bookingFunctions = inject(BookingFunctionsService);

  loadBookings = createEffect(() =>
    this.actions.pipe(
      ofType(loadBookingsAction),
      exhaustMap(() => this.bookingFunctions.getBookings()),
      map((bookings) => loadBookingSuccessAction({ bookings: bookings })),
      catchError((error: FirebaseError) => of(loadBookingsFailAction({ error: error.message }))),
    ),
  );
}
