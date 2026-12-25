import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { calculateProgramPrice, isValidProgramSelection } from '../../../../models/booking/program-price';
import { createAdminEndpoint } from '../../shared/http';

const firestore = getFirestore();
const quotes = firestore.collection('programPriceQuotes');

export const createQuote = createAdminEndpoint(async (req, res, user) => {
  const body = req.body as {
    customerId?: unknown; months?: unknown; sessionsPerWeek?: unknown; discountBasisPoints?: unknown;
  };
  const customerId = typeof body?.customerId === 'string' ? body.customerId.trim() : '';
  if (!customerId || customerId.includes('/') ||
      typeof body.months !== 'number' || typeof body.sessionsPerWeek !== 'number' ||
      !isValidProgramSelection(body.months, body.sessionsPerWeek) ||
      typeof body.discountBasisPoints !== 'number' ||
      !Number.isInteger(body.discountBasisPoints) ||
      body.discountBasisPoints < 0 || body.discountBasisPoints > 10000) {
    throw new HttpsError('invalid-argument', 'Vælg en kunde, et forløb og en gyldig rabat');
  }
  const price = calculateProgramPrice(body.months, body.sessionsPerWeek, body.discountBasisPoints);
  const ref = quotes.doc();
  const quote = {
    ...price,
    customerId,
    status: 'draft' as const,
    createdAt: new Date().toISOString(),
    createdBy: user.uid,
  };
  await firestore.runTransaction(async (transaction) => {
    const customer = await transaction.get(firestore.collection('users').doc(customerId));
    if (!customer.exists) {
      throw new HttpsError('not-found', 'Kunden blev ikke fundet');
    }
    transaction.create(ref, quote);
  });
  res.json({ id: ref.id, ...quote });
});

export const getQuotes = createAdminEndpoint(async (_req, res) => {
  const snapshot = await quotes.get();
  res.json(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
});
