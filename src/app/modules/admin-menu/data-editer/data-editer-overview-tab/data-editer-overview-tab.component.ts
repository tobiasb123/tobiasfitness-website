import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { UserProfile } from '@models/auth/interfaces';
import { Booking } from '@models/booking/interfaces';
import moment from '../../../core/helpers/date-time';

@Component({
  selector: 'app-data-editer-overview-tab',
  templateUrl: './data-editer-overview-tab.component.html',
  styleUrl: './data-editer-overview-tab.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DataEditerOverviewTabComponent {
  selectedUser = input<UserProfile | undefined>(undefined);
  bookings = input<Booking[]>([]);
  editRequested = output<void>();
  upcomingBookings = computed(() => {
    const now = moment();
    return this.bookings()
      .filter((booking) => booking.uid === this.selectedUser()?.uid)
      .map((booking) => ({
        booking,
        start: moment(`${booking.date} ${String(booking.timePeriod.start.hour).padStart(2, '0')}:${String(booking.timePeriod.start.minute).padStart(2, '0')}`, 'YYYY-MM-DD HH:mm', true),
        end: moment(`${booking.date} ${String(booking.timePeriod.end.hour).padStart(2, '0')}:${String(booking.timePeriod.end.minute).padStart(2, '0')}`, 'YYYY-MM-DD HH:mm', true),
      }))
      .filter(({ start, end }) => start.isValid() && end.isValid() && end.isAfter(now))
      .sort((a, b) => a.start.valueOf() - b.start.valueOf());
  });
}
