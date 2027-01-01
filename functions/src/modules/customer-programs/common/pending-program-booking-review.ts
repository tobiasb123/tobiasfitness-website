import { FieldValue, getFirestore, Transaction } from 'firebase-admin/firestore';
import { PendingProgramBookingReviewReason } from '@models/booking/customer-program';

export async function markPendingProgramBookingReview(
  transaction: Transaction,
  booking: FirebaseFirestore.DocumentData,
  bookingId: string,
  reason: PendingProgramBookingReviewReason,
  at: string,
): Promise<void> {
  const programId = typeof booking.trainingProgramId === 'string' ? booking.trainingProgramId : '';
  if (!programId || programId.includes('/')) return;

  const programRef = getFirestore().collection('trainingPrograms').doc(programId);
  const snapshot = await transaction.get(programRef);
  const program = snapshot.data();
  if (!program || program.kind !== 'quote-draft-v1' || program.status !== 'pending' ||
      program.priceStatus !== 'proposed' || program.customerId !== booking.uid ||
      program.firstBookingId !== bookingId) return;

  const review = { reason, bookingId, at };
  transaction.update(programRef, {
    bookingReviewRequired: true,
    approvedContractId: FieldValue.delete(),
    approvedAt: FieldValue.delete(),
    approvedBy: FieldValue.delete(),
    bookingReview: review,
    bookingReviewHistory: FieldValue.arrayUnion(review),
    updatedAt: at,
  });
}
