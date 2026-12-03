const { test, mock, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const records = new Map();
const deleteFile = mock.fn(async () => {});
const set = mock.fn(async (id, value) => records.set(id, value));
const remove = mock.fn(async (id) => records.delete(id));
const doc = (id = 'new-review') => ({
  id,
  set: (value) => set(id, value),
  get: async () => ({
    exists: records.has(id),
    data: () => records.get(id),
    ref: { delete: () => remove(id) },
  }),
});
mock.method(require('firebase-admin/firestore'), 'getFirestore', () => ({
  collection: () => ({ doc }),
}));
mock.method(require('firebase-admin/storage'), 'getStorage', () => ({
  bucket: () => ({ file: (path) => ({ delete: (options) => deleteFile(path, options) }) }),
}));
const factory = require('../lib/functions/src/shared/http/endpoint-factory.shared.js');
const users = require('../lib/functions/src/modules/auth/common/auth.common.js');
const profiles = new Map();
mock.method(users, 'getUser', async (uid) => {
  if (!profiles.has(uid)) {
    throw new (require('firebase-functions/https').HttpsError)('not-found', 'Bruger blev ikke fundet');
  }
  return profiles.get(uid);
});
const adminHandlers = [];
mock.method(factory, 'createAdminEndpoint', (handler) => {
  adminHandlers.push(handler);
  return handler;
});
const { createReview, deleteReview } = require('../lib/functions/src/modules/storage/storage.js');
const response = () => ({ json: mock.fn() });
const valid = { uid: 'client', rating: 5, text: ' God oplevelse ' };

beforeEach(() => {
  records.clear();
  profiles.clear();
  profiles.set('client', { firstName: ' Anna ', lastName: ' Jensen ', age: 30 });
  set.mock.resetCalls();
  remove.mock.resetCalls();
  deleteFile.mock.resetCalls();
  deleteFile.mock.mockImplementation(async () => {});
});

test('admin endpoints create a public image-free review with normalized values', async () => {
  assert.ok(adminHandlers.includes(createReview));
  assert.ok(adminHandlers.includes(deleteReview));
  const res = response();
  await createReview({ body: { ...valid, fullName: 'Forged', age: 100 } }, res);
  const created = records.get('new-review');
  assert.deepEqual(created.review, { fullName: 'Anna Jensen', age: 30, rating: 5, text: 'God oplevelse' });
  assert.equal(created.uid, 'client');
  assert.equal(created.fileUrl, '');
  assert.deepEqual(res.json.mock.calls[0].arguments[0], created);
});

test('rejects invalid review data and invalid ids without writing', async () => {
  for (const body of [null, { ...valid, uid: '  ' }, { ...valid, uid: 'a/b' },
    { ...valid, text: ' ' }, { ...valid, rating: 4.5 }, { ...valid, rating: '5' }]) {
    await assert.rejects(createReview({ body }, response()), { code: 'invalid-argument' });
  }
  await assert.rejects(createReview({ body: { ...valid, uid: 'missing' } }, response()), { code: 'not-found' });
  profiles.set('client', { firstName: 'Anna', lastName: 'Jensen', age: 121 });
  await assert.rejects(createReview({ body: valid }, response()), { code: 'invalid-argument' });
  await assert.rejects(deleteReview({ body: { id: 'a/b' } }, response()), { code: 'invalid-argument' });
  await assert.rejects(deleteReview({ body: { id: 'missing' } }, response()), { code: 'not-found' });
  assert.equal(set.mock.callCount(), 0);
  assert.equal(remove.mock.callCount(), 0);
});

test('deletes image-free and image-backed reviews, preserving the document on storage failure', async () => {
  records.set('plain', { filePath: '' });
  await deleteReview({ body: { id: 'plain' } }, response());
  assert.equal(deleteFile.mock.callCount(), 0);
  assert.equal(records.has('plain'), false);

  records.set('photo', { filePath: 'reviews/photo.jpg' });
  deleteFile.mock.mockImplementationOnce(async () => { throw new Error('storage unavailable'); });
  await assert.rejects(deleteReview({ body: { id: 'photo' } }, response()), /storage unavailable/);
  assert.equal(records.has('photo'), true);
  await deleteReview({ body: { id: 'photo' } }, response());
  assert.deepEqual(deleteFile.mock.calls[1].arguments, ['reviews/photo.jpg', { ignoreNotFound: true }]);
  assert.equal(records.has('photo'), false);
});
