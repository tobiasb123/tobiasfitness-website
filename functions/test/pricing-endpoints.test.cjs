const { test, mock, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.resolve(__dirname, process.env.FUNCTIONS_TEST_BUILD || '../lib');
const write = mock.fn();
let customerExists = true;
const firestore = {
  collection: (name) => ({
    doc: (id) => ({ id: id || 'quote-id', collection: name }),
  }),
  runTransaction: async (callback) => callback({
    get: async () => ({ exists: customerExists }),
    create: (ref, data) => write(ref, data),
  }),
};
mock.method(require('firebase-admin/firestore'), 'getFirestore', () => firestore);
const factory = require(path.join(root, 'functions/src/shared/http/endpoint-factory.shared.js'));
mock.method(factory, 'createAdminEndpoint', (handler) => handler);
const { createQuote } = require(path.join(root, 'functions/src/modules/pricing/pricing.js'));

beforeEach(() => {
  customerExists = true;
  write.mock.resetCalls();
});

test('persists a server-calculated draft rather than client-supplied prices', async () => {
  const res = { json: mock.fn() };
  await createQuote({ body: {
    customerId: 'customer', months: 3, sessionsPerWeek: 2, discountBasisPoints: 1000, totalPriceOre: 1,
  } }, res, { uid: 'admin' });
  const saved = write.mock.calls[0].arguments[1];
  assert.equal(saved.totalPriceOre, 972000);
  assert.equal(saved.hourlyPriceOre, 40500);
  assert.equal(saved.createdBy, 'admin');
  assert.equal(saved.status, 'draft');
  assert.equal(res.json.mock.calls[0].arguments[0].id, 'quote-id');
});

test('rejects invalid input and missing customers without writing', async () => {
  const res = { json: mock.fn() };
  for (const body of [
    { customerId: 'customer', months: 1, sessionsPerWeek: 1, discountBasisPoints: 10001 },
    { customerId: 'other/customer', months: 1, sessionsPerWeek: 1, discountBasisPoints: 0 },
    { customerId: 'customer', months: 13, sessionsPerWeek: 1, discountBasisPoints: 0 },
    { customerId: 'customer', months: 1, sessionsPerWeek: 5, discountBasisPoints: 0 },
  ]) {
    await assert.rejects(createQuote({ body }, res, { uid: 'admin' }));
  }
  customerExists = false;
  await assert.rejects(createQuote({ body: {
    customerId: 'customer', months: 1, sessionsPerWeek: 1, discountBasisPoints: 0,
  } }, res, { uid: 'admin' }));
  assert.equal(write.mock.callCount(), 0);
});
