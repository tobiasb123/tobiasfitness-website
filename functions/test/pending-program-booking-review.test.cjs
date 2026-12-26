const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const firestoreModule = require('firebase-admin/firestore');
const build = process.env.BOOKING_TEST_BUILD;
if (!build || !path.isAbsolute(build)) throw new Error('BOOKING_TEST_BUILD must be an absolute path.');

const programData = new Map();
const updates = [];
const firestore = {
  collection: (name) => ({
    doc: (id) => ({ path: `${name}/${id}`, id }),
  }),
};
mock.method(firestoreModule, 'getFirestore', () => firestore);
const { markPendingProgramBookingReview } = require(path.join(
  build, 'functions', 'src', 'modules', 'customer-programs', 'common', 'pending-program-booking-review',
));
const transaction = {
  get: async (ref) => ({ data: () => programData.get(ref.path) }),
  update: (ref, data) => updates.push({ ref, data }),
};

test('marks only a matching pending proposed program and retains a review event', async () => {
  const programId = 'program-1';
  programData.set(`trainingPrograms/${programId}`, {
    customerId: 'customer-1', firstBookingId: 'booking-1',
    kind: 'quote-draft-v1', status: 'pending', priceStatus: 'proposed',
  });
  await markPendingProgramBookingReview(transaction, {
    uid: 'customer-1', trainingProgramId: programId,
  }, 'booking-1', 'first_booking_cancelled', '2030-01-02T00:00:00.000Z');

  assert.equal(updates.length, 1);
  assert.equal(updates[0].ref.path, 'trainingPrograms/program-1');
  assert.equal(updates[0].data.bookingReviewRequired, true);
  assert.deepEqual(updates[0].data.bookingReview, {
    reason: 'first_booking_cancelled', bookingId: 'booking-1', at: '2030-01-02T00:00:00.000Z',
  });
  assert.equal(updates[0].data.updatedAt, '2030-01-02T00:00:00.000Z');
  assert.ok(updates[0].data.bookingReviewHistory);
});

test('does not flag unrelated, non-pending, or non-proposed programs', async () => {
  const cases = [
    { programId: 'other-booking', booking: { uid: 'customer-1', firstBookingId: 'booking-2' }, bookingId: 'booking-1' },
    { programId: 'other-customer', booking: { uid: 'customer-2', firstBookingId: 'booking-1' }, bookingId: 'booking-1' },
    { programId: 'active', booking: { uid: 'customer-1', firstBookingId: 'booking-1' }, bookingId: 'booking-1' },
    { programId: 'accepted', booking: { uid: 'customer-1', firstBookingId: 'booking-1' }, bookingId: 'booking-1' },
  ];
  programData.set('trainingPrograms/other-booking', {
    kind: 'quote-draft-v1', status: 'pending', priceStatus: 'proposed', customerId: 'customer-1',
    firstBookingId: 'booking-2',
  });
  programData.set('trainingPrograms/other-customer', {
    kind: 'quote-draft-v1', status: 'pending', priceStatus: 'proposed', customerId: 'customer-2',
    firstBookingId: 'booking-1',
  });
  programData.set('trainingPrograms/active', {
    kind: 'quote-draft-v1', status: 'active', priceStatus: 'proposed', customerId: 'customer-1',
    firstBookingId: 'booking-1',
  });
  programData.set('trainingPrograms/accepted', {
    kind: 'quote-draft-v1', status: 'pending', priceStatus: 'accepted', customerId: 'customer-1',
    firstBookingId: 'booking-1',
  });
  for (const item of cases) {
    const before = updates.length;
    await markPendingProgramBookingReview(transaction, {
      uid: 'customer-1', trainingProgramId: item.programId,
    }, item.bookingId, 'first_booking_rescheduled', '2030-01-03T00:00:00.000Z');
    assert.equal(updates.length, before, item.programId);
  }
});
