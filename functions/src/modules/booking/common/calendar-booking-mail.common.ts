import { BookingBase } from '@models/booking/interfaces';

type CalendarMailAction = 'created' | 'rescheduled' | 'cancelled';

const escapeMailText = (value: string): string =>
  value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character] || character);

export function calendarBookingMail(booking: BookingBase, action: CalendarMailAction): string {
  const content = {
    created: {
      title: 'Booking bekræftet',
      message: 'Din booking er nu oprettet og er klar til at blive fulgt op.',
    },
    rescheduled: {
      title: 'Booking ændret',
      message: 'Din booking er blevet ændret. Her er de opdaterede oplysninger.',
    },
    cancelled: {
      title: 'Booking aflyst',
      message: 'Din booking er blevet aflyst.',
    },
  }[action];
  const name = escapeMailText(`${booking.firstName} ${booking.lastName}`);
  const date = escapeMailText(booking.date.split('-').reverse().join('-'));
  const formatTime = (time: BookingBase['timePeriod']['start']) =>
    `${String(time.hour).padStart(2, '0')}:${String(time.minute).padStart(2, '0')}`;
  const time = escapeMailText(`${formatTime(booking.timePeriod.start)} - ${formatTime(booking.timePeriod.end)}`);
  const service = escapeMailText(booking.service);
  const accountSection = action === 'cancelled' ? '' : `
              <p style="margin: 0 0 16px; font-size: 15px;">Du kan administrere og få overblik over din booking direkte i din konto.</p>
              <p style="margin: 0 0 24px;">
                <a href="https://tbfitness.dk/account-management#bookings-section" style="display: inline-block; background-color: #2563eb; color: #ffffff; text-decoration: none; padding: 12px 20px; border-radius: 8px; font-weight: bold;">Gå til kontooversigt</a>
              </p>
              <p style="margin: 0 0 8px; font-size: 14px; color: #475569;">Hvis du ønsker at aflyse eller ændre din booking, skal du sende en mail til <a href="mailto:pt@tbfitness.dk" style="color: #2563eb; text-decoration: none;">pt@tbfitness.dk</a>.</p>`;

  return `<div style="font-family: Arial, sans-serif; background-color: #f5f7fb; padding: 24px;">
    <div style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 16px rgba(0, 0, 0, 0.08);">
      <div style="background-color: #0f172a; padding: 24px 32px; color: #ffffff;">
        <h2 style="margin: 0 0 8px; font-size: 24px;">${content.title}</h2>
        <p style="margin: 0; font-size: 15px; color: #cbd5e1;">Hej ${name}</p>
      </div>
      <div style="padding: 32px; color: #1f2937;">
        <p style="margin: 0 0 16px; font-size: 16px;">${content.message}</p>
        <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-left: 4px solid #2563eb; border-radius: 8px; padding: 16px 20px; margin-bottom: 20px;">
          <p style="margin: 0 0 8px; font-size: 15px;"><strong>Navn:</strong> ${name}</p>
          <p style="margin: 0 0 8px; font-size: 15px;"><strong>Dato:</strong> ${date}</p>
          <p style="margin: 0 0 8px; font-size: 15px;"><strong>Tid:</strong> kl. ${time}</p>
          <p style="margin: 0; font-size: 15px;"><strong>Service:</strong> ${service}</p>
        </div>${accountSection}
        <p style="margin: 0 0 8px; font-size: 14px; color: #475569;">Hvis du har nogle spørgsmål er du meget velkommen til at kontakte mig via hjemmesiden.</p>
        <p style="margin: 0; font-size: 14px; color: #475569;">Venlig hilsen<br />Tobias Bastholm</p>
      </div>
      <div style="padding: 0 32px 24px;">
        <img src="https://tbfitness.dk/Tobias_Bastholm_Fitness_Logo.png" alt="Firma Logo" width="100%" style="display: block; max-width: 240px; margin: 0 auto;" />
      </div>
    </div>
  </div>`;
}
