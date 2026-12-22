import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildApp } from '../dist/app.js';
import { FilePersistence } from '../dist/persistence.js';
import { ComplaintStore } from '../dist/store.js';

// A change of a common problem is written once: a failed write leaves the whole group as it was.
const call = (app, method, url, payload) => app.inject({ method, url, headers: { 'x-demo-user': 'manager-1' }, ...(payload ? { payload } : {}) });

async function setup(t) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'ef-group-'));
  process.env.PERSIST_FILE = join(dir, 'snapshot.json');
  const app = buildApp();
  delete process.env.PERSIST_FILE;
  t.after(async () => { await app.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const ids = [];
  for (let n = 0; n < 3; n++) {
    const created = await app.inject({ method: 'POST', url: '/complaints', headers: { 'x-demo-user': 'employee-1' },
      payload: { type: 'problem', categoryId: 'documents', description: `Не найти версию инструкции ${n}` } });
    ids.push(created.json().id);
  }
  assert.equal((await call(app, 'POST', '/problems', { title: 'Версии инструкций', complaintIds: ids })).statusCode, 201);
  const statuses = () => ids.map(id => app.store.get(id).status);
  return { app, ids, statuses };
}

/** Fails every write that would change the last member, as a disk filling up in the middle of the group would. */
function failWritesOf(t, app, id) {
  const before = JSON.stringify(app.store.get(id));
  const original = FilePersistence.prototype.save;
  return t.mock.method(FilePersistence.prototype, 'save', function (records) {
    if (JSON.stringify(records.find(item => item.id === id)) !== before) throw new Error('simulated disk failure');
    return original.call(this, records);
  });
}

for (const [name, method, path, payload] of [
  ['status change', 'PATCH', 'status', { status: 'in_review' }],
  ['decision', 'POST', 'decision', { outcome: 'rejected', explanation: 'Объяснение решения.' }],
]) {
  test(`a failed write of a group ${name} changes nothing and can be retried`, async t => {
    const { app, ids, statuses } = await setup(t);
    const failure = failWritesOf(t, app, ids[2]);
    assert.equal((await call(app, method, `/complaints/${ids[0]}/${path}`, payload)).statusCode, 500);
    assert.deepEqual(statuses(), ['new', 'new', 'new']);
    failure.mock.restore();
    assert.ok((await call(app, method, `/complaints/${ids[0]}/${path}`, payload)).statusCode < 300);
    assert.ok(statuses().every(status => status !== 'new'));
  });
}

test('a failed write of a group undo changes nothing and can be retried', async t => {
  const { app, ids, statuses } = await setup(t);
  assert.equal((await call(app, 'PATCH', `/complaints/${ids[0]}/status`, { status: 'in_review' })).statusCode, 200);
  const failure = failWritesOf(t, app, ids[2]);
  assert.equal((await call(app, 'POST', `/complaints/${ids[0]}/undo`)).statusCode, 500);
  assert.deepEqual(statuses(), ['in_review', 'in_review', 'in_review']);
  failure.mock.restore();
  assert.equal((await call(app, 'POST', `/complaints/${ids[0]}/undo`)).statusCode, 200);
  assert.deepEqual(statuses(), ['new', 'new', 'new']);
});

test('the database gets a group in one batch', async () => {
  const batches = [];
  const store = new ComplaintStore(undefined, { async load() { return []; }, async save() {}, async replaceAll() {}, async close() {},
    async saveMany(items) { batches.push(items.map(item => item.id)); } });
  store.seed();
  await store.flush();
  batches.length = 0;
  store.saveMany(store.list().slice(0, 3));
  await store.flush();
  assert.deepEqual(batches, [['complaint-1', 'complaint-2', 'complaint-3']]);
});

test('a failed write while creating a common problem links nothing and can be retried', async t => {
  const { app } = await setup(t);
  const ids = [];
  for (let n = 0; n < 2; n++) {
    const created = await app.inject({ method: 'POST', url: '/complaints', headers: { 'x-demo-user': 'employee-1' },
      payload: { type: 'problem', categoryId: 'documents', description: `Нет шаблона договора ${n}` } });
    ids.push(created.json().id);
  }
  const failure = failWritesOf(t, app, ids[1]);
  const body = { title: 'Шаблоны договоров', complaintIds: ids };
  assert.equal((await call(app, 'POST', '/problems', body)).statusCode, 500);
  assert.equal(app.store.get(ids[0]).problem, undefined);
  failure.mock.restore();
  assert.equal((await call(app, 'POST', '/problems', body)).statusCode, 201);
});
