import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import test from 'node:test';
import { bearer, dataset } from '../../tests/fixtures/api.mjs';
import { buildApp as buildPlainApp } from '../dist/app.js';
import { ComplaintStore } from '../dist/store.js';

function setup(t, change) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'ef-partial-'));
  const path = join(dir, 'snapshot.json');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = new ComplaintStore(path, undefined, dataset()); store.saveInitial();
  // A change of the directory writes the people next to the requests, as a real installation has them.
  store.updateCategory(store.referenceData.categories[0].id, { dueInDays: 5 });
  const records = JSON.parse(fs.readFileSync(path, 'utf8'));
  const total = records.length;
  change(records);
  const text = JSON.stringify(records);
  fs.writeFileSync(path, text);
  const warnings = t.mock.method(process, 'emitWarning', () => {});
  const start = build => {
    process.env.PERSIST_FILE = path;
    try { return build(); } finally { delete process.env.PERSIST_FILE; }
  };
  return { dir, path, text, total, warnings, start,
    backups: () => fs.readdirSync(dir).filter(name => name.startsWith(`${basename(path)}.bak-`)) };
}

test('records that fail the check are set aside, the others stay and the whole file is backed up', async t => {
  const { dir, path, text, total, warnings, start, backups } = setup(t, records => {
    records[2].description = ['private text'];
    records[5].number = records[4].number;
    records[7].number = 'A-99999999999999999999';
    records.push(null);
  });
  const app = start(() => buildPlainApp()); t.after(() => app.close());
  const kept = app.store.list().map(item => item.id);
  assert.equal(kept.length, total - 3);
  assert.ok(kept.includes(JSON.parse(text)[4].id), 'the first record with a number stays');
  assert.equal(backups().length, 1);
  assert.equal(fs.readFileSync(join(dir, backups()[0]), 'utf8'), text);
  assert.equal(JSON.parse(fs.readFileSync(path, 'utf8')).length, total - 3);
  const warning = String(warnings.mock.calls[0].arguments[0]);
  assert.deepEqual(JSON.parse(warning).setAside, [2, 5, 7, total]);
  assert.ok(!warning.includes('private text'));
  // The rewritten file is complete: the next start finds nothing to set aside.
  const next = start(() => buildPlainApp()); t.after(() => next.close());
  assert.deepEqual(next.store.list().map(item => item.id), kept);
  assert.equal(backups().length, 1); assert.equal(warnings.mock.calls.length, 1);
});

test('without a backup the readable records are shown, and nothing is written until it succeeds', async t => {
  const { dir, path, text, total, start, backups } = setup(t, records => {
    records[2].description = null;
    // Such a request is released at the start, which needs a write.
    assert.equal(records[8].status, 'in_progress');
    records[8].assignee = { ...records[8].assignee, id: 'employee-1' };
  });
  const errors = t.mock.method(console, 'error', () => {});
  const copy = t.mock.method(fs, 'copyFileSync', () => { throw Object.assign(new Error('simulated denied backup'), { code: 'EACCES' }); });
  const app = start(() => buildPlainApp()); t.after(() => app.close());
  assert.equal(app.store.list().length, total - 1);
  assert.ok(errors.mock.calls.length > 0);
  const create = () => app.inject({ method: 'POST', url: '/complaints', headers: { authorization: bearer('employee-1') },
    payload: { type: 'problem', categoryId: 'documents', description: 'Сохранить после резервной копии.' } });
  assert.equal((await create()).statusCode, 500);
  assert.equal(fs.readFileSync(path, 'utf8'), text);
  assert.deepEqual(backups(), []);
  copy.mock.restore();
  assert.equal((await create()).statusCode, 201);
  assert.equal(fs.readFileSync(join(dir, backups()[0]), 'utf8'), text);
  assert.equal(JSON.parse(fs.readFileSync(path, 'utf8')).length, total);
  // The next start finishes what this one could not write.
  const next = start(() => buildPlainApp()); t.after(() => next.close());
  assert.equal(next.store.get(JSON.parse(text)[8].id).assignee, null);
});
