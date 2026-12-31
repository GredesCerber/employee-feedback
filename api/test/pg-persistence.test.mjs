// Г8: PostgreSQL storage without a real database. pg.Pool is replaced by an
// in-memory fake that understands exactly the statements pg-persistence.ts sends
// and stages writes inside BEGIN..COMMIT, so a failed saveMany can be checked
// for rollback.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import pg from 'pg';
import { createPgPersistence } from '../dist/pg-persistence.js';

function installFakePool(t, { failInsertId, loseConnectionAt } = {}) {
  const state = { configs: [], statements: [], rows: new Map(), ended: false, released: 0, clients: [], listeners: {} };
  class FakeClient extends EventEmitter {
    constructor() { super(); this.tx = null; }
    async query(sql, params = []) {
      const text = sql.replace(/\s+/g, ' ').trim();
      state.statements.push(text);
      const target = this.tx ?? state.rows;
      if (text.startsWith('CREATE TABLE IF NOT EXISTS complaints') || text.startsWith('CREATE TABLE IF NOT EXISTS app_state') || text.startsWith('CREATE TABLE IF NOT EXISTS audit_log')) return { rows: [] };
      if (text === 'BEGIN') { this.tx = new Map(state.rows); return { rows: [] }; }
      if (text === 'COMMIT') { state.rows = this.tx; this.tx = null; return { rows: [] }; }
      if (text === 'ROLLBACK') { this.tx = null; return { rows: [] }; }
      if (text === 'SELECT data FROM complaints') return { rows: [...target.values()].map(data => ({ data: structuredClone(data) })) };
      if (text.startsWith('INSERT INTO complaints (id, data) VALUES ($1, $2::jsonb)')) {
        const [id, json] = params;
        assert.equal(typeof json, 'string', 'data must be sent as a JSON string for ::jsonb');
        // A connection closed by the server fails the running query and emits "error" on the client, like pg does.
        if (id === loseConnectionAt) { const lost = new Error('Connection terminated unexpectedly'); this.emit('error', lost); throw lost; }
        if (id === failInsertId) throw new Error('simulated insert failure');
        const upsert = text.includes('ON CONFLICT (id) DO UPDATE');
        if (target.has(id) && !upsert) throw new Error(`duplicate key value violates unique constraint "complaints_pkey"`);
        target.set(id, JSON.parse(json));
        return { rows: [] };
      }
      throw new Error(`unexpected SQL in fake pool: ${text}`);
    }
    release(error) { state.released += 1; this.releasedWith = error; }
  }
  class FakePool extends FakeClient {
    constructor(config) { super(); state.configs.push(config); }
    async connect() { const client = new FakeClient(); state.clients.push(client); return client; }
    async end() { state.ended = true; }
    on(event, listener) { state.listeners[event] = listener; return this; }
  }
  t.mock.property(pg, 'Pool', FakePool);
  return state;
}

const complaint = (id, extra = {}) => ({ id, number: id.toUpperCase(), status: 'new', description: `text ${id}`, history: [], ...extra });

test('creates the table and round-trips complaints as JSONB', async t => {
  const state = installFakePool(t);
  const db = await createPgPersistence('postgres://u:p@db.example.com/app');
  assert.match(state.statements[0], /^CREATE TABLE IF NOT EXISTS complaints \( ?id text PRIMARY KEY, data jsonb NOT NULL/);
  assert.deepEqual(await db.load(), []);
  const item = complaint('complaint-1', { tags: ['кухня'], location: { building: 'A' } });
  await db.save(item);
  assert.deepEqual(await db.load(), [item]);
  await db.close();
  assert.equal(state.ended, true);
});

test('save upserts: the second save of the same id replaces the row', async t => {
  installFakePool(t);
  const db = await createPgPersistence('postgres://u:p@db.example.com/app');
  await db.save(complaint('complaint-1'));
  await db.save(complaint('complaint-1', { status: 'resolved' }));
  const rows = await db.load();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 'resolved');
});

test('TLS: hosted URLs use encryption without CA pinning, local ones skip TLS', async t => {
  const state = installFakePool(t);
  const cases = [
    ['postgres://u:p@ep-x.eu-central-1.aws.neon.tech/app?sslmode=require', { rejectUnauthorized: false }],
    ['postgres://u:p@dpg-x.oregon-postgres.render.com/app', { rejectUnauthorized: false }],
    ['postgres://u:p@localhost:5432/app', false],
    ['postgres://u:p@127.0.0.1:5432/app', false],
    ['postgres://u:p@db:5432/app?sslmode=disable', false],
  ];
  for (const [url] of cases) await createPgPersistence(url);
  assert.deepEqual(state.configs.map(c => c.ssl), cases.map(([, ssl]) => ssl));
  for (const config of state.configs) {
    assert.equal(config.max, 3);
    assert.equal(config.connectionTimeoutMillis, 15_000);
  }
});

test('TLS: an sslmode in the connection string decides over the option of the pool', async t => {
  const state = installFakePool(t);
  t.mock.method(process, 'emitWarning', () => {});
  const cases = [
    ['postgres://u:p@db.example.com/app', { rejectUnauthorized: false }],
    // Checked against the known certificate authorities: Node verifies unless it is told not to.
    ['postgres://u:p@db.example.com/app?sslmode=require', {}],
    ['postgres://u:p@db.example.com/app?sslmode=verify-full', {}],
    ['postgres://u:p@localhost:5432/app?sslmode=verify-full', {}],
    ['postgres://u:p@db.example.com/app?sslmode=disable', false],
  ];
  for (const [url, ssl] of cases) {
    await createPgPersistence(url);
    assert.deepEqual(new pg.Client(state.configs.at(-1)).connectionParameters.ssl, ssl, url);
  }
});

test('saveMany writes a group in one transaction and rolls it back on a failure', async t => {
  const state = installFakePool(t, { failInsertId: 'group-2' });
  const db = await createPgPersistence('postgres://u:p@db.example.com/app');
  await db.save(complaint('group-1'));
  await assert.rejects(db.saveMany([complaint('group-1', { status: 'resolved' }), complaint('group-2')]), /simulated insert failure/);
  assert.equal((await db.load())[0].status, 'new');
  assert.ok(state.statements.includes('ROLLBACK'));
  assert.ok(!state.statements.includes('COMMIT'));
  assert.equal(state.released, 1);
  await db.saveMany([complaint('group-1', { status: 'resolved' }), complaint('group-3')]);
  assert.deepEqual((await db.load()).map(row => [row.id, row.status]), [['group-1', 'resolved'], ['group-3', 'new']]);
});

test('an idle connection closed by the server is logged instead of ending the process', async t => {
  const state = installFakePool(t);
  const errors = t.mock.method(console, 'error', () => {});
  const db = await createPgPersistence('postgres://u:p@db.example.com/app');
  state.listeners.error(Object.assign(new Error('terminating connection due to administrator command'), { code: '57P01' }));
  const line = JSON.parse(errors.mock.calls[0].arguments[0]);
  assert.deepEqual([line.level, line.code, line.errorCode], ['error', 'DATABASE_CONNECTION_CLOSED', '57P01']);
  await db.save(complaint('complaint-1'));
  assert.equal((await db.load()).length, 1);
});

test('a connection lost in the middle of a group write fails the write instead of ending the process', async t => {
  const state = installFakePool(t, { loseConnectionAt: 'group-2' });
  const db = await createPgPersistence('postgres://u:p@db.example.com/app');
  await assert.rejects(db.saveMany([complaint('group-1'), complaint('group-2')]), /Connection terminated/);
  await db.saveMany([complaint('group-1'), complaint('group-3')]);
  assert.deepEqual((await db.load()).map(row => row.id), ['group-1', 'group-3']);
  // The broken connection does not go back to the pool, the good one does; no listener stays on either.
  assert.deepEqual(state.clients.map(client => client.releasedWith?.message), ['Connection terminated unexpectedly', undefined]);
  assert.deepEqual(state.clients.map(client => client.listenerCount('error')), [0, 0]);
});

test('characters that jsonb does not have are stored as U+FFFD, the rest stays as it is', async t => {
  installFakePool(t);
  const db = await createPgPersistence('postgres://u:p@db.example.com/app');
  const text = 'до\0после 🙂 \ud800 конец \udc00';
  const expected = 'до\ufffdпосле 🙂 \ufffd конец \ufffd';
  await db.save(complaint('complaint-1', { description: text }));
  await db.saveMany([complaint('complaint-2', { history: [{ text }] }), complaint('complaint-3')]);
  const rows = await db.load();
  assert.equal(rows[0].description, expected);
  assert.equal(rows[1].history[0].text, expected);
});
