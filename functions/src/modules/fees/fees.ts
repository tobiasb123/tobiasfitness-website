import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { createAdminEndpoint, createAuthEndpoint } from '../../shared/http';
import { requireFeeDemoEnvironment } from './fee-demo-environment';

const firestore = getFirestore();
const feesCollection = firestore.collection('fees');
const paymentsCollection = firestore.collection('payments');

const readString = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : '';

const assertOre = (value: unknown): number => {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new HttpsError('invalid-argument', 'Beløbet er ugyldigt');
  }
  return value;
};

export const getMyFees = createAuthEndpoint(async (req, res, user) => {
  const snapshot = await feesCollection.where('customerId', '==', user.uid).get();
  res.json(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
});

export const getFees = createAdminEndpoint(async (req, res) => {
  const snapshot = await feesCollection.get();
  res.json(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
});

export const getMyPayments = createAuthEndpoint(async (req, res, user) => {
  const snapshot = await paymentsCollection.where('customerId', '==', user.uid).get();
  res.json(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
});

export const getPayments = createAdminEndpoint(async (req, res) => {
  const snapshot = await paymentsCollection.get();
  res.json(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
});

export const createFee = createAdminEndpoint(async (req, res, user) => {
  requireFeeDemoEnvironment(process.env);
  const body = req.body as {
    customerId?: unknown;
    bookingId?: unknown;
    trainingProgramId?: unknown;
    type?: unknown;
    originalSessionPriceOre?: unknown;
    percentage?: unknown;
    reason?: unknown;
  };
  const customerId = readString(body.customerId);
  const bookingId = readString(body.bookingId);
  const trainingProgramId = readString(body.trainingProgramId);
  const reason = readString(body.reason);
  if (!customerId || !bookingId || !trainingProgramId || !reason ||
      !['cancellation', 'no_show'].includes(readString(body.type))) {
    throw new HttpsError('invalid-argument', 'Gebyr-oplysningerne er ufuldstændige');
  }
  if (customerId.includes('/') || bookingId.includes('/') || trainingProgramId.includes('/')) {
    throw new HttpsError('invalid-argument', 'Gebyr-id er ugyldigt');
  }
  const originalSessionPriceOre = assertOre(body.originalSessionPriceOre);
  const percentage = typeof body.percentage === 'number'
    ? body.percentage
    : 0;
  if (!Number.isInteger(percentage) || percentage < 1 || percentage > 100) {
    throw new HttpsError('invalid-argument', 'Gebyrprocenten skal være mellem 1 og 100');
  }
  const type = readString(body.type) as 'cancellation' | 'no_show';
  const amountOre = Math.round(originalSessionPriceOre * percentage / 100);
  const now = new Date().toISOString();

  const feeId = await firestore.runTransaction(async (transaction) => {
    const bookingSnapshot = await transaction.get(firestore.collection('bookings').doc(bookingId));
    if (!bookingSnapshot.exists ||
        bookingSnapshot.data()?.uid !== customerId) {
      throw new HttpsError('failed-precondition', 'Booking og kunde stemmer ikke overens');
    }
    const programSnapshot = await transaction.get(
      firestore.collection('training-programs').doc(trainingProgramId),
    );
    if (!programSnapshot.exists ||
        programSnapshot.data()?.assignedToUid !== customerId) {
      throw new HttpsError('failed-precondition', 'Forløbet og kunden stemmer ikke overens');
    }
    const existing = await transaction.get(
      feesCollection.where('bookingId', '==', bookingId),
    );
    const activeDuplicate = existing.docs.some((doc) =>
      !['cancelled', 'waived'].includes(String(doc.data()?.status)));
    if (activeDuplicate) {
      throw new HttpsError('already-exists', 'Et aktivt gebyr af denne type findes allerede');
    }
    const ref = feesCollection.doc();
    transaction.create(ref, {
      customerId,
      bookingId,
      trainingProgramId,
      type,
      originalSessionPriceOre,
      percentage,
      amountOre,
      reason,
      status: 'pending',
      createdBy: user.uid,
      createdAt: now,
      updatedAt: now,
    });
    transaction.create(firestore.collection('feeEvents').doc(), {
      feeId: ref.id,
      bookingId,
      customerId,
      type: 'created',
      reason,
      actorUid: user.uid,
      at: now,
    });
    return ref.id;
  });

  res.json({ id: feeId, amountOre, status: 'pending' });
});

export const waiveFee = createAdminEndpoint(async (req, res, user) => {
  requireFeeDemoEnvironment(process.env);
  const body = req.body as { feeId?: unknown; reason?: unknown };
  const feeId = readString(body.feeId);
  const reason = readString(body.reason);
  if (!feeId || feeId.includes('/') || !reason) {
    throw new HttpsError('invalid-argument', 'Gebyr og begrundelse er påkrævet');
  }
  const now = new Date().toISOString();
  await firestore.runTransaction(async (transaction) => {
    const ref = feesCollection.doc(feeId);
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) {
      throw new HttpsError('not-found', 'Gebyr findes ikke');
    }
    if (!['pending', 'attached'].includes(String(snapshot.data()?.status))) {
      throw new HttpsError('failed-precondition', 'Gebyr kan ikke frafaldes');
    }
    transaction.update(ref, {
      status: 'waived',
      updatedAt: now,
      waivedBy: user.uid,
      waivedAt: now,
      waiverReason: reason,
    });
    transaction.create(firestore.collection('feeEvents').doc(), {
      feeId,
      customerId: snapshot.data()?.customerId,
      bookingId: snapshot.data()?.bookingId,
      type: 'waived',
      reason,
      actorUid: user.uid,
      at: now,
    });
  });
  res.json({ id: feeId, status: 'waived' });
});

export const createPayment = createAdminEndpoint(async (req, res, user) => {
  requireFeeDemoEnvironment(process.env);
  const body = req.body as {
    customerId?: unknown;
    trainingProgramId?: unknown;
    period?: unknown;
    baseAmountOre?: unknown;
  };
  const customerId = readString(body.customerId);
  const trainingProgramId = readString(body.trainingProgramId);
  const period = readString(body.period);
  if (!customerId || !trainingProgramId || !/^\d{4}-\d{2}$/.test(period)) {
    throw new HttpsError('invalid-argument', 'Betalingsoplysningerne er ugyldige');
  }
  const baseAmountOre = assertOre(body.baseAmountOre);
  const now = new Date().toISOString();
  const ref = paymentsCollection.doc();
  await ref.create({
    customerId,
    trainingProgramId,
    period,
    baseAmountOre,
    feeAmountOre: 0,
    adjustmentOre: 0,
    totalAmountOre: baseAmountOre,
    paidAmountOre: 0,
    status: 'pending',
    createdBy: user.uid,
    createdAt: now,
    updatedAt: now,
  });
  res.json({ id: ref.id, status: 'pending', totalAmountOre: baseAmountOre });
});

export const attachFeesToPayment = createAdminEndpoint(async (req, res, user) => {
  requireFeeDemoEnvironment(process.env);
  const body = req.body as { paymentId?: unknown; feeIds?: unknown };
  const paymentId = readString(body.paymentId);
  if (!paymentId || paymentId.includes('/') || !Array.isArray(body.feeIds)) {
    throw new HttpsError('invalid-argument', 'Betaling og gebyr-id er påkrævet');
  }
  const feeIds = [...new Set(body.feeIds
    .filter((id): id is string => typeof id === 'string')
    .map((id) => id.trim())
    .filter((id) => id && !id.includes('/')))];
  if (!feeIds.length) {
    throw new HttpsError('invalid-argument', 'Mindst ét gebyr skal vælges');
  }
  const now = new Date().toISOString();
  const result = await firestore.runTransaction(async (transaction) => {
    const paymentRef = paymentsCollection.doc(paymentId);
    const paymentSnapshot = await transaction.get(paymentRef);
    if (!paymentSnapshot.exists) {
      throw new HttpsError('not-found', 'Betaling findes ikke');
    }
    const payment = paymentSnapshot.data();
    if (String(payment.status) === 'paid' || String(payment.status) === 'cancelled') {
      throw new HttpsError('failed-precondition', 'Betalingens gebyrer kan ikke ændres');
    }
    let feeAmountOre = 0;
    for (const feeId of feeIds) {
      const feeSnapshot = await transaction.get(feesCollection.doc(feeId));
      if (!feeSnapshot.exists) {
        throw new HttpsError('not-found', 'Et gebyr findes ikke');
      }
      const fee = feeSnapshot.data();
      if (fee.customerId !== payment.customerId ||
          fee.trainingProgramId !== payment.trainingProgramId ||
          String(fee.status) !== 'pending') {
        throw new HttpsError('failed-precondition', 'Gebyr kan ikke knyttes til betalingen');
      }
      feeAmountOre += assertOre(fee.amountOre);
      transaction.update(feesCollection.doc(feeId), {
        status: 'attached',
        nextPaymentId: paymentId,
        updatedAt: now,
      });
      transaction.create(firestore.collection('feeEvents').doc(), {
        feeId,
        customerId: fee.customerId,
        bookingId: fee.bookingId,
        type: 'attached',
        reason: `Knyttet til betaling ${paymentId}`,
        actorUid: user.uid,
        at: now,
      });
    }
    const baseAmountOre = assertOre(payment.baseAmountOre);
    const adjustmentOre = assertOre(payment.adjustmentOre);
    transaction.update(paymentRef, {
      feeAmountOre: FieldValue.increment(feeAmountOre),
      totalAmountOre: baseAmountOre + adjustmentOre + feeAmountOre +
        assertOre(payment.feeAmountOre),
      updatedAt: now,
    });
    return { feeAmountOre };
  });
  res.json({ id: paymentId, attachedFeeCount: feeIds.length, feeAmountOre: result.feeAmountOre });
});

export const markPaymentPaid = createAdminEndpoint(async (req, res, user) => {
  requireFeeDemoEnvironment(process.env);
  const body = req.body as { paymentId?: unknown; paidAmountOre?: unknown; paymentReference?: unknown };
  const paymentId = readString(body.paymentId);
  if (!paymentId || paymentId.includes('/')) {
    throw new HttpsError('invalid-argument', 'Betalings-id er ugyldigt');
  }
  const paidAmountOre = assertOre(body.paidAmountOre);
  const paymentReference = readString(body.paymentReference);
  const now = new Date().toISOString();
  let status: 'pending' | 'partially_paid' | 'paid';
  await firestore.runTransaction(async (transaction) => {
    const paymentRef = paymentsCollection.doc(paymentId);
    const snapshot = await transaction.get(paymentRef);
    if (!snapshot.exists) {
      throw new HttpsError('not-found', 'Betaling findes ikke');
    }
    const payment = snapshot.data();
    const totalAmountOre = assertOre(payment.totalAmountOre);
    if (paidAmountOre > totalAmountOre) {
      throw new HttpsError('invalid-argument', 'Betalt beløb overstiger betalingsbeløbet');
    }
    const attachedFees = paidAmountOre === totalAmountOre
      ? await transaction.get(feesCollection.where('nextPaymentId', '==', paymentId))
      : null;
    if (paidAmountOre === 0) {
      status = 'pending';
    } else if (paidAmountOre === totalAmountOre) {
      status = 'paid';
    } else {
      status = 'partially_paid';
    }
    transaction.update(paymentRef, {
      paidAmountOre,
      status,
      ...(paidAmountOre === totalAmountOre ? { paidAt: now } : {}),
      ...(paymentReference ? { paymentReference } : {}),
      updatedAt: now,
      markedPaidBy: user.uid,
    });
    if (status === 'paid') {
      for (const feeDoc of attachedFees?.docs ?? []) {
        if (String(feeDoc.data()?.status) === 'attached') {
          transaction.update(feeDoc.ref, {
            status: 'paid',
            paidAt: now,
            paidBy: user.uid,
            updatedAt: now,
          });
          transaction.create(firestore.collection('feeEvents').doc(), {
            feeId: feeDoc.id,
            customerId: feeDoc.data()?.customerId,
            bookingId: feeDoc.data()?.bookingId,
            type: 'paid',
            reason: `Betaling ${paymentId} er betalt`,
            actorUid: user.uid,
            at: now,
          });
        }
      }
    }
  });
  res.json({ id: paymentId, paidAmountOre, status });
});
