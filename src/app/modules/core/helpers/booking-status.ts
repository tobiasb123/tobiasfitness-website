import { Booking } from '@models/booking/interfaces';

export function bookingStatusLabel(status: Booking['status']): string {
  const labels: Record<NonNullable<Booking['status']>, string> = {
    pending: 'Afventer',
    awaiting_contract: 'Afventer aftale',
    awaiting_guardian: 'Afventer værge',
    confirmed: 'Bekræftet',
    completed: 'Afsluttet',
    cancelled: 'Aflyst',
    no_show: 'Udeblevet',
    expired: 'Udløbet',
  };
  return status ? labels[status] : 'Ikke registreret';
}
