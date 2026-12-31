import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildApp, bearer, dataset } from '../../tests/fixtures/api.mjs';
import { FilePersistence } from '../dist/persistence.js';
import { ComplaintStore } from '../dist/store.js';

// A change of a common problem is written once: a failed write leaves the whole group as it was.
const call = (app, method, url, payload) => app.inject({ method, url, headers: { authorization: bearer('manager-1') }, ...(payload ? { payload } : {}) });

async function setup(t) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'ef-group-'));
  const path = join(dir, 'snapshot.json');
  process.env.PERSIST_FILE = path;
  const app = buildApp();
  delete process.env.PERSIST_FILE;
  t.after(async () => { await app.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const ids = [];
  for (let n = 0; n < 3; n++) {
    const created = await app.inject({ method: 'POST', url: '/complaints', headers: { authorization: bearer('employee-1') },
      payload: { type: 'problem', categoryId: 'documents', description: `Не найти версию инструкции ${n}` } });
    ids.push(created.json().id);
  }
  assert.equal((await call(app, 'POST', '/problems', { title: 'Версии инструкций', complaintIds: ids })).statusCode, 201);
  const statuses = () => ids.map(id => app.store.get(id).status);
  return { app, ids, statuses, path };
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
  const store = new ComplaintStore(undefined, { async load() { return []; }, async save() {}, async close() {},
    async saveMany(items) { batches.push(items.map(item => item.id)); } }, dataset());
  store.saveInitial();
  await store.flush();
  batches.length = 0;
  store.saveMany(store.list().slice(0, 3));
  await store.flush();
  assert.deepEqual(batches, [['complaint-1', 'complaint-2', 'complaint-3']]);
});

test('a row the database refuses does not hold back unrelated writes queued before it', async t => {
  const saved = [];
  const refuse = ids => { if (ids.includes('complaint-9')) throw new Error('refused row'); saved.push(ids); };
  const store = new ComplaintStore(undefined, { async load() { return []; }, async close() {},
    async save(item) { refuse([item.id]); }, async saveMany(items) { refuse(items.map(item => item.id)); } });
  const [a, b, c, d] = ['complaint-1', 'complaint-2', 'complaint-3', 'complaint-9'].map(id => ({ id }));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  // All of this is queued while the first write is running.
  store.save({ id: 'complaint-0' });
  store.save(a);
  store.saveMany([b, c]);
  store.saveMany([c, d]);
  store.save({ id: 'complaint-5' });
  await store.flush();
  // Overlapping groups stay together: b, c and d wait for the refused row, a does not.
  assert.deepEqual(saved, [['complaint-0'], ['complaint-1']]);
});

test('a failed write while creating a common problem links nothing and can be retried', async t => {
  const { app } = await setup(t);
  const ids = [];
  for (let n = 0; n < 2; n++) {
    const created = await app.inject({ method: 'POST', url: '/complaints', headers: { authorization: bearer('employee-1') },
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

test('the longest allowed decision of a group stays readable after a restart', async t => {
  const { app, ids, path } = await setup(t);
  assert.equal((await call(app, 'PATCH', `/complaints/${ids[0]}/status`, { status: 'in_review' })).statusCode, 200);
  // A pair of code units per character: the limit counts characters, and none of them is split.
  const explanation = '🙂'.repeat(5000);
  assert.equal((await call(app, 'POST', `/complaints/${ids[0]}/decision`, { outcome: 'closed', explanation })).statusCode, 201);
  const linked = app.store.get(ids[1]);
  assert.equal(linked.decision.explanation, explanation);
  assert.equal([...linked.history.at(-1).text].length, 5000);
  assert.match(linked.history.at(-1).text, /^(?:🙂)+ \(Решено в рамках общей проблемы «Версии инструкций»\.\)$/u);
  assert.deepEqual(new FilePersistence(path).load(), app.store.list());
});

test('a stored history text over the limit is cut instead of refusing the whole file', async t => {
  const { app, ids, path } = await setup(t);
  const records = app.store.list();
  records.find(item => item.id === ids[0]).history.at(-1).text = 'я'.repeat(5050);
  fs.writeFileSync(path, JSON.stringify(records));
  const loaded = new FilePersistence(path).load();
  assert.equal(loaded?.length, records.length);
  assert.equal(loaded.find(item => item.id === ids[0]).history.at(-1).text, 'я'.repeat(5000));
});
