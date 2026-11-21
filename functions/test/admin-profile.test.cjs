const { test, mock, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const profile = {
  uid: 'customer',
  firstName: 'Anna',
  lastName: 'Test',
  age: 30,
  email: 'old@example.test',
  phoneNumber: '12345678',
  address: { street: 'Testvej', postalCode: 1000, city: 'København' },
  admin: true,
};
const write = mock.fn(async () => {});
const firestore = { collection: () => ({ doc: (uid) => ({ update: (changes) => write(uid, changes) }) }) };
mock.method(require('firebase-admin/firestore'), 'getFirestore', () => firestore);
const updateUser = mock.fn(async () => {});
mock.method(require('firebase-admin/auth'), 'getAuth', () => ({
  getUser: async () => ({ email: profile.email, emailVerified: true }),
  updateUser,
}));
const factory = require('../lib/functions/src/shared/http/endpoint-factory.shared.js');
mock.method(factory, 'createAdminEndpoint', (handler) => handler);
const users = require('../lib/functions/src/modules/auth/common/auth.common.js');
mock.method(users, 'getUser', async () => profile);
const { updateUserProfile } = require('../lib/functions/src/modules/admin/admin.js');
const response = () => ({ json: mock.fn() });

beforeEach(() => {
  write.mock.resetCalls();
  write.mock.mockImplementation(async () => {});
  updateUser.mock.resetCalls();
  updateUser.mock.mockImplementation(async () => {});
});

test('updates the selected profile and login email without changing admin privileges', async () => {
  const res = response();
  await updateUserProfile({ body: { ...profile, firstName: 'Anne', email: 'new@example.test', admin: false } }, res);
  assert.deepEqual(updateUser.mock.calls[0].arguments, ['customer', { email: 'new@example.test' }]);
  assert.equal(write.mock.calls[0].arguments[0], 'customer');
  assert.equal(write.mock.calls[0].arguments[1].firstName, 'Anne');
  assert.equal('admin' in write.mock.calls[0].arguments[1], false);
  assert.equal(res.json.mock.calls[0].arguments[0].admin, true);
});

test('rejects invalid input without changing either account', async () => {
  await assert.rejects(updateUserProfile({ body: { ...profile, age: 121 } }, response()));
  await assert.rejects(updateUserProfile({ body: { ...profile, uid: 'other/user' } }, response()));
  assert.equal(write.mock.callCount(), 0);
  assert.equal(updateUser.mock.callCount(), 0);
});

test('restores login email if the profile write fails', async () => {
  write.mock.mockImplementation(async () => { throw new Error('write failed'); });
  const log = mock.method(console, 'error', () => {});
  try {
    await assert.rejects(
      updateUserProfile({ body: { ...profile, email: 'new@example.test' } }, response()),
      /Profilen kunne ikke gemmes/,
    );
    assert.deepEqual(updateUser.mock.calls[1].arguments, [
      'customer', { email: 'old@example.test', emailVerified: true },
    ]);
  } finally {
    log.mock.restore();
  }
});
