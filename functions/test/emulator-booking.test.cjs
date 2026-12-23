const assert = require('node:assert/strict');
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');
const { isDateBlocked, periodsOverlap } = require('../lib/models/booking/booking-availability');

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';
initializeApp({ projectId: 'demo-tbfitness' });
const firestore = getFirestore();
const functionsUrl = 'http://127.0.0.1:5001/demo-tbfitness/europe-west1';
const marker = `BookingTest${Date.now()}`;
const email = `${marker.toLowerCase()}@example.invalid`;

async function request(url, options) {
  const response = await fetch(url, options);
  const body = await response.json();
  assert.ok(response.ok, `HTTP ${response.status}: ${JSON.stringify(body)}`);
  return body;
}

async function main() {
  const auth = await request(
    'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'fictitious-test-password', returnSecureToken: true }),
    },
  );
  const uid = auth.localId;
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.idToken}` };

  try {
    await firestore.collection('users').doc(uid).create({
      firstName: marker, lastName: 'Test', email, phoneNumber: '12345678',
    });
    const availability = await request(`${functionsUrl}/booking-getAvailability`);
    const bookedSlots = await request(`${functionsUrl}/booking-getBookedSlots`);
    const date = new Date('2080-01-01T12:00:00Z');
    const slots = [];
    for (let i = 0; i < 366 && slots.length < 2; i++) {
      const dateString = date.toISOString().slice(0, 10);
      const weekday = date.getUTCDay();
      if (!availability.blockedDays.includes(weekday)) {
        const period = availability.timePeriods.find((candidate) =>
          !isDateBlocked(dateString, candidate, availability.dateBlocks) &&
          !bookedSlots.some((booked) => booked.date === dateString &&
            periodsOverlap(booked.timePeriod, candidate)));
        if (period) slots.push({ date: dateString, timePeriod: period });
      }
      date.setUTCDate(date.getUTCDate() + 1);
    }
    assert.equal(slots.length, 2, 'Not enough test slots available');
    for (const [index, slot] of slots.entries()) {
      const reservation = await request(`${functionsUrl}/booking-reserveBookingSlot`, {
        method: 'POST', headers, body: JSON.stringify(slot),
      });
      const booking = await request(`${functionsUrl}/booking-newBooking`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ...slot, uid, firstName: marker, lastName: 'Test', email,
          phoneNumber: '12345678', reservationId: reservation.id,
          ...(index === 0
            ? { service: 'Testforløb' }
            : { service: 'Særligt møde', serviceDescription: '  Testbeskrivelse  ' }),
        }),
      });
      assert.equal(booking.uid, uid);
      if (index === 0) {
        assert.equal(Object.hasOwn(booking, 'serviceDescription'), false);
      } else {
        assert.equal(booking.serviceDescription, 'Testbeskrivelse');
      }
    }
    console.log('Normal and special-meeting bookings succeeded.');
  } finally {
    for (const [collection, field] of [['bookings', 'uid'], ['bookingReservations', 'customerId']]) {
      const docs = await firestore.collection(collection).where(field, '==', uid).get();
      await Promise.all(docs.docs.map((doc) => doc.ref.delete()));
    }
    const messages = await firestore.collection('emulator-mail').get();
    await Promise.all(messages.docs.filter((doc) => String(doc.data().html).includes(marker))
      .map((doc) => doc.ref.delete()));
    await firestore.collection('users').doc(uid).delete();
    await getAuth().deleteUser(uid);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
