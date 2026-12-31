import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import test from 'node:test';
import { buildHostedApp, bearer, dataset } from '../../tests/fixtures/api.mjs';

/** Fake durable storage: survives "restarts" of the app, no network. */
function fakePersistence() {
  const rows = new Map();
  return {
    rows,
    load: async () => [...rows.values()].map(item => structuredClone(item)),
    save: async item => { rows.set(item.id, structuredClone(item)); },
    close: async () => {},
  };
}
const newComplaint = { type: 'problem', categoryId: 'cross_department', description: 'Нужна ясная заявка.' };

test('complaints survive an app restart when persistence is configured', async () => {
  const persistence = fakePersistence();
  const first = await buildHostedApp({}, { database: persistence });
  const created = await first.inject({ method: 'POST', url: '/complaints', payload: newComplaint,
    headers: { authorization: bearer('employee-1') } });
  assert.equal(created.statusCode, 201, created.body);
  const { id } = created.json();
  await first.close();

  const second = await buildHostedApp({}, { database: persistence });
  const fetched = await second.inject({ url: `/complaints/${id}`, headers: { authorization: bearer('employee-1') } });
  assert.equal(fetched.statusCode, 200);
  assert.equal(second.store.list().length, persistence.rows.size);
  await second.close();
});

test('initial data is stored once and not duplicated on later starts', async () => {
  const persistence = fakePersistence();
  const first = await buildHostedApp({}, { database: persistence });
  await first.close();
  const count = persistence.rows.size;
  assert.ok(count > 0);
  const second = await buildHostedApp({}, { database: persistence });
  await second.close();
  assert.equal(persistence.rows.size, count);
});

test('a failing database does not break requests', async () => {
  const persistence = { ...fakePersistence(), save: async () => { throw new Error('db down'); } };
  const app = await buildHostedApp({}, { database: persistence });
  const response = await app.inject({ method: 'POST', url: '/complaints', payload: newComplaint,
    headers: { authorization: bearer('employee-1') } });
  assert.equal(response.statusCode, 201);
  await app.close();
});

test('serves the built frontend, SPA routes and the /api prefix from one service', async t => {
  const webRoot = mkdtempSync(join(tmpdir(), 'web-'));
  writeFileSync(join(webRoot, 'index.html'), '<!doctype html><title>app</title>');
  const app = await buildHostedApp({}, { webRoot });
  t.after(() => app.close());
  const page = await app.inject({ url: '/queue/A-001', headers: { accept: 'text/html' } });
  assert.equal(page.statusCode, 200);
  assert.match(page.body, /<title>app<\/title>/);
  const health = await app.inject({ url: '/api/health' });
  assert.equal(health.statusCode, 200);
  assert.equal(health.json().status, 'ok');
  const list = await app.inject({ url: '/api/complaints', headers: { authorization: bearer('manager-1') } });
  assert.equal(list.statusCode, 200);
  const missing = await app.inject({ url: '/api/nope', headers: { accept: 'application/json' } });
  assert.equal(missing.statusCode, 404);
  assert.equal(missing.json().code, 'NOT_FOUND');
});

test('page navigation to /summary gets the SPA, while the API route stays an API', async t => {
  const webRoot = mkdtempSync(join(tmpdir(), 'web-'));
  writeFileSync(join(webRoot, 'index.html'), '<!doctype html><title>app</title>');
  const app = await buildHostedApp({}, { webRoot });
  t.after(() => app.close());
  const page = await app.inject({ url: '/summary', headers: { accept: 'text/html,application/xhtml+xml' } });
  assert.equal(page.statusCode, 200);
  assert.match(page.body, /<title>app<\/title>/);
  const api = await app.inject({ url: '/api/summary', headers: { authorization: bearer('admin-1'), accept: 'application/json' } });
  assert.equal(api.statusCode, 200);
});

test('a failed database write is retried and not lost', async () => {
  let failing = true;
  const persistence = fakePersistence();
  const flaky = { ...persistence, save: async item => {
    if (failing) throw new Error('db down');
    return persistence.save(item);
  } };
  const app = await buildHostedApp({}, { database: flaky });
  app.store.retryDelayMs = 10_000;
  const created = await app.inject({ method: 'POST', url: '/complaints', payload: newComplaint,
    headers: { authorization: bearer('employee-1') } });
  assert.equal(created.statusCode, 201);
  const { id } = created.json();
  await app.store.flush();
  assert.ok(app.store.writeError);
  assert.ok(!persistence.rows.has(id));
  failing = false;
  await app.close();
  assert.ok(persistence.rows.has(id), 'close() must write the pending complaint once the database is back');
});

/** App whose database can be switched off, with its log lines. */
async function loggedApp() {
  const lines = [];
  const stream = new Writable({ write(chunk, _encoding, done) { lines.push(JSON.parse(chunk.toString())); done(); } });
  const state = { failing: false, attempts: 0 };
  const persistence = fakePersistence();
  const refused = () => Object.assign(new Error('invalid input syntax for type json'), { code: '22P02', where: `JSON data, line 1: ${newComplaint.description}` });
  const app = await buildHostedApp({ logger: { level: 'info', stream } }, { database: { ...persistence,
    save: async item => {
      state.attempts += 1;
      if (state.outage) throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
      if (state.failing || item.id === state.refusedId) throw refused();
      return persistence.save(item);
    } } });
  app.store.retryDelayMs = 10_000;
  await app.store.flush();
  const submit = () => app.inject({ method: 'POST', url: '/complaints', payload: newComplaint, headers: { authorization: bearer('employee-1') } });
  const ready = async () => (await app.inject({ url: '/health/ready' })).json();
  const events = name => lines.filter(line => line.event === name);
  return { app, state, submit, ready, events, text: () => JSON.stringify(lines) };
}

test('failed database writes are logged once, counted in /health/ready and logged again on recovery', async () => {
  const { app, state, submit, ready, events, text } = await loggedApp();
  assert.equal((await ready()).pendingWrites, 0);
  state.failing = true;
  for (let n = 0; n < 2; n++) assert.equal((await submit()).statusCode, 201);
  await app.store.flush();
  assert.equal((await ready()).pendingWrites, 2);
  assert.equal(events('database_write_failed').length, 1);
  assert.equal(events('database_write_failed')[0].code, '22P02');
  assert.equal(events('database_write_recovered').length, 0);
  state.failing = false;
  await app.store.flush();
  assert.equal((await ready()).pendingWrites, 0);
  assert.equal(events('database_write_recovered').length, 1);
  await app.close();
  assert.equal(events('database_writes_lost').length, 0);
  assert.ok(!text().includes(newComplaint.description), 'the log must not contain request text');
});

test('stopping with unsaved changes is logged', async () => {
  const { app, state, submit, events } = await loggedApp();
  state.failing = true;
  await submit();
  await app.close();
  assert.deepEqual(events('database_writes_lost').map(line => line.pendingWrites), [1]);
});

test('stopping during a write that fails tries once more', async () => {
  const persistence = fakePersistence();
  let attempts = 0, fail;
  const app = await buildHostedApp({}, { initialData: { ...dataset(), complaints: [] }, database: { ...persistence, save: async item => {
    attempts += 1;
    if (attempts === 1) await new Promise((_resolve, reject) => { fail = () => reject(new Error('connection lost')); });
    return persistence.save(item);
  } } });
  const submit = () => app.inject({ method: 'POST', url: '/complaints', payload: newComplaint, headers: { authorization: bearer('employee-1') } });
  const ids = [(await submit()).json().id, (await submit()).json().id];
  const closed = app.close();
  setTimeout(() => fail(), 50);
  await closed;
  assert.deepEqual([...persistence.rows.keys()].sort(), ids);
  assert.equal(attempts, 3);
});

test('stopping during an outage ends after a second attempt', async () => {
  const { app, state, submit, events } = await loggedApp();
  state.failing = true;
  await submit();
  await app.store.flush();
  const before = state.attempts;
  await app.close();
  assert.equal(state.attempts - before, 2);
  assert.equal(events('database_writes_lost').length, 1);
});

test('an outage is logged while a refused change is still pending, once per outage', async () => {
  const { app, state, submit, events } = await loggedApp();
  const codes = () => events('database_write_failed').map(line => line.code);
  const retry = async times => { for (let n = 0; n < times; n++) await app.store.flush(); };
  state.refusedId = (await submit()).json().id;
  await app.store.flush();
  app.store.save(app.store.get(state.refusedId));
  await retry(3);
  assert.deepEqual(codes(), ['22P02']);
  state.outage = true;
  await submit();
  await retry(3);
  assert.deepEqual(codes(), ['22P02', 'ECONNREFUSED']);
  state.outage = false;
  await retry(3);
  assert.equal(app.store.pendingWrites, 1);
  state.outage = true;
  await retry(3);
  // One line when the refused change is the only trouble again, one for the second outage; none per retry.
  assert.deepEqual(codes(), ['22P02', 'ECONNREFUSED', '22P02', 'ECONNREFUSED']);
  state.outage = state.refusedId = null;
  await app.close();
  assert.equal(events('database_write_recovered').length, 1);
});
