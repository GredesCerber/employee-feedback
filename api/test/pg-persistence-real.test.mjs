// #412: createPgPersistence against a real PostgreSQL. The test writes rows, so it never
// reads DATABASE_URL: it needs TEST_DATABASE_URL and works inside its own temporary schema.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { setTimeout } from 'node:timers/promises';
import pg from 'pg';
import { createPgPersistence } from '../dist/pg-persistence.js';

const url = process.env.TEST_DATABASE_URL;
// CI must never pass without this check: there a missing database is a failure, not a skip.
const required = Boolean(process.env.CI);
const skip = url || required ? false : 'TEST_DATABASE_URL is not set: the real PostgreSQL check is skipped (see infra/ENV.md).';

const complaint = (id, extra = {}) => ({ id, number: id, status: 'new', description: `текст ${id}`, history: [], ...extra });
const byId = items => [...items].sort((a, b) => a.id < b.id ? -1 : 1);

test('real PostgreSQL: save, load, saveMany and rollback', { skip }, async t => {
  assert.ok(url, 'TEST_DATABASE_URL is not set, but CI requires the real PostgreSQL check (see infra/ENV.md).');
  const schema = `ef_test_${randomUUID().replaceAll('-', '')}`;
  const admin = new pg.Client({ connectionString: url });
  await admin.connect().catch(cause => {
    throw new Error('PostgreSQL from TEST_DATABASE_URL is not reachable: start it or fix the address (see infra/ENV.md).', { cause });
  });
  let db;
  // One hook: node:test runs several in registration order, which would close the client before the drop.
  t.after(async () => {
    await db?.close();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  });
  await admin.query(`CREATE SCHEMA ${schema}`);

  const scoped = new URL(url);
  scoped.searchParams.set('options', `-c search_path=${schema}`);
  scoped.searchParams.set('application_name', schema);
  db = await createPgPersistence(scoped.href);
  // Stop before any write if the server or a pooler ignored the search_path.
  const tables = await admin.query('SELECT table_name FROM information_schema.tables WHERE table_schema = $1', [schema]);
  assert.ok(tables.rows.some(row => row.table_name === 'complaints'), 'the tables were not created in the test schema');

  assert.deepEqual(await db.load(), []);
  const first = complaint('complaint-1', { tags: ['кухня'], location: { latitude: 51.1, longitude: 71.4 } });
  await db.save(first);
  assert.deepEqual(await db.load(), [first]);
  await db.save({ ...first, status: 'closed' });
  assert.deepEqual(await db.load(), [{ ...first, status: 'closed' }]);

  await db.save({ ...first, description: 'до\0после 🙂 \ud800' });
  assert.equal((await db.load())[0].description, 'до\ufffdпосле 🙂 \ufffd');

  const group = [complaint('complaint-1', { status: 'in_review' }), complaint('complaint-2')];
  await db.saveMany(group);
  assert.deepEqual(byId(await db.load()), group);

  // A row without an id fails the second insert: the first change of the group is rolled back too.
  await assert.rejects(db.saveMany([complaint('complaint-1', { status: 'rejected' }), { ...complaint('complaint-3'), id: null }]), /null value/);
  assert.deepEqual(byId(await db.load()), group);

  // The server closes the idle connections: the process goes on and the next query opens a new one.
  const errors = t.mock.method(console, 'error', () => {});
  const closed = await admin.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = $1', [schema]);
  assert.ok(closed.rows.length > 0, 'the pool keeps an idle connection');
  for (let n = 0; n < 100 && errors.mock.callCount() < closed.rows.length; n++) await setTimeout(50);
  assert.equal(errors.mock.callCount(), closed.rows.length);
  assert.deepEqual(byId(await db.load()), group);

  // The same in the middle of a group write: a lock keeps the group waiting until its connection is closed.
  await admin.query('BEGIN');
  await admin.query(`SELECT 1 FROM ${schema}.complaints WHERE id = 'complaint-2' FOR UPDATE`);
  const interrupted = assert.rejects(db.saveMany(group.map(item => ({ ...item, status: 'rejected' }))));
  let ended = 0;
  for (let n = 0; n < 100 && ended === 0; n++) {
    await setTimeout(50);
    ended = (await admin.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = $1 AND wait_event_type = 'Lock'`, [schema])).rows.length;
  }
  await admin.query('COMMIT');
  assert.equal(ended, 1, 'the group write was waiting for the lock');
  await interrupted;
  assert.deepEqual(byId(await db.load()), group);
  await db.saveMany(group);
});
