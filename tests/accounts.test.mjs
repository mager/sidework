import test from 'node:test';
import assert from 'node:assert/strict';
import { accountStore } from '../src/lib/accounts.mjs';

function memoryDatabase() {
  const records = new Map();
  const snapshot = id => ({ exists: records.has(id), data: () => structuredClone(records.get(id)) });
  const update = (ref, fields) => {
    if (!records.has(ref.id)) throw new Error('not-found');
    records.set(ref.id, { ...records.get(ref.id), ...fields });
  };
  const quota = new Map();
  let serial = Promise.resolve();
  return {
    records, quota,
    collection: name => name === 'sidework_accounts' ? {
      doc: id => ({ id, get: async () => snapshot(id), update: async fields => update({ id }, fields) }),
      where(field, op, value) {
        assert.deepEqual([field, op, value], ['status', '==', 'approved']);
        return { select: () => ({ query: true }) };
      },
    } : {
      doc: id => ({ key: name + '/' + id, get: async () => ({ exists: quota.has(id), data: () => quota.get(id) }) }),
    },
    runTransaction(action) {
      const run = serial.then(() => action({
        get: async ref => ref.query
          ? { docs: [...records.keys()].filter(id => records.get(id).status === 'approved').map(id => ({ id })) }
          : ref.key ? ref.get() : snapshot(ref.id),
        update,
        set: (ref, value) => { assert.equal(ref.key, 'sidework_admission/preview'); quota.set('preview', value); },
        create(ref, fields) {
          assert.equal(records.has(ref.id), false);
          records.set(ref.id, structuredClone(fields));
        },
      }));
      serial = run.catch(() => {});
      return run;
    },
  };
}

const identity = id => ({ githubId: String(id), login: 'user-' + id, email: id + '@example.invalid' });

test('preview admits 100 including the owner, then waitlists without consuming extra seats on repeat login', async () => {
  const db = memoryDatabase(), store = accountStore({ ownerId: '17733' }, db);
  const users = await Promise.all(Array.from({ length: 101 }, (_, i) => store.save(identity(i + 1), false)));
  assert.equal(users[98].status, 'approved');
  assert.equal(users[99].status, 'waiting');
  assert.equal(users[100].status, 'waiting');
  const owner = await store.save(identity(17733), true);
  assert.equal(owner.status, 'approved');
  assert.equal(owner.email_updates, true);
  assert.equal((await store.save(identity(1), true)).email_updates, false);
  assert.equal((await store.save(identity(100), true)).status, 'waiting');
  assert.equal([...db.records.values()].filter(a => a.status === 'approved').length, 100);
  assert.equal(await store.find('456'), null);
  await assert.rejects(store.find('../17733'), /Invalid account/);
});

test('launch counts existing approvals and preserves prior waiting decisions', async () => {
  const db = memoryDatabase(), store = accountStore({ ownerId: '1' }, db);
  for (let i = 1; i <= 99; i++) db.records.set(String(i), { status: 'approved' });
  db.records.set('150', { status: 'waiting' });
  assert.equal((await store.save(identity(150), false)).status, 'waiting');
  assert.equal((await store.save(identity(100), false)).status, 'approved');
  assert.equal((await store.save(identity(101), false)).status, 'waiting');
  assert.deepEqual(db.quota.get('preview'), { used: 100, closed: true, ownerId: '1' });
});

test('missing owner configuration and closed admission never grant new accounts access', async () => {
  const db = memoryDatabase();
  assert.equal((await accountStore({}, db).save(identity(22), false)).status, 'waiting');
  db.quota.set('preview', { used: 99, closed: true, ownerId: '1' });
  assert.equal((await accountStore({ ownerId: '1' }, db).save(identity(23), false)).status, 'waiting');
  db.quota.set('preview', { used: -1, closed: false, ownerId: '1' });
  await assert.rejects(accountStore({ ownerId: '1' }, db).save(identity(24), false));
  assert.equal(db.records.has('24'), false);
});

test('repeat sign-in preserves approval and consent while refreshing identity', async () => {
  const db = memoryDatabase(), store = accountStore({ ownerId: '17733' }, db);
  const initial = await store.save({ githubId: '17733', login: 'mager', email: 'old@example.com' }, true);
  db.records.get('17733').status = 'waiting';
  await store.setUpdates('17733', false);
  const repeat = await store.save({ githubId: '17733', login: 'new-handle', email: 'new@example.com' }, true);
  assert.equal(repeat.status, 'waiting');
  assert.equal(repeat.email_updates, false);
  assert.equal(repeat.created_at, initial.created_at);
  assert.equal(repeat.login, 'new-handle');
  assert.equal(repeat.email, 'new@example.com');
  assert.equal((await store.find('17733')).email_updates, false);
  await assert.rejects(store.setUpdates('999', true), /not-found/);
  assert.equal(await store.find('999'), null);
});

test('an owner configuration change cannot bypass a full preview', async () => {
  const db = memoryDatabase();
  db.quota.set('preview', { used: 100, closed: true, ownerId: '1' });
  await assert.rejects(accountStore({ ownerId: '2' }, db).save(identity(2), false));
  assert.equal(db.records.has('2'), false);
  db.quota.clear();
  for (let i = 1; i <= 100; i++) db.records.set(String(i), { status: 'approved' });
  await assert.rejects(accountStore({ ownerId: '101' }, db).save(identity(101), false));
  assert.equal(db.records.has('101'), false);
});
