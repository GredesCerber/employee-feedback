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

const create = app => app.inject({ method: 'POST', url: '/complaints', headers: { authorization: bearer('employee-1') },
  payload: { type: 'problem', categoryId: 'documents', description: 'Новое обращение после восстановления.' } });

test('the number of a request set aside is not given to a new one, after a restart either', async t => {
  const { path, text, total, start, backups } = setup(t, records => {
    // The highest number; the others have an impossible number, no text at all, or a number only in the id.
    Object.assign(records[2], { id: 'complaint-900', number: 'A-900', description: null });
    records.push({ number: 'A-9007199254740991' }, { number: 'A-9007199254740000' }, { number: { toString: null } }, { id: 'complaint-901', number: 7 });
  });
  const first = start(() => buildPlainApp()); await first.close();
  // Nothing was created before the restart: only the copy still has the number.
  assert.equal(JSON.parse(fs.readFileSync(path, 'utf8')).length, total - 1);
  assert.equal(backups().length, 1);
  const next = start(() => buildPlainApp()); t.after(() => next.close());
  const created = (await create(next)).json();
  assert.deepEqual([created.id, created.number], ['complaint-902', 'A-902']);
  // The repaired request goes back next to it.
  const repaired = { ...JSON.parse(text)[2], description: 'Исправленный текст.' };
  fs.writeFileSync(path, JSON.stringify([...JSON.parse(fs.readFileSync(path, 'utf8')), repaired]));
  const last = start(() => buildPlainApp()); t.after(() => last.close());
  assert.equal(last.store.get('complaint-900').number, 'A-900');
  assert.equal(last.store.get('complaint-902').number, 'A-902');
  assert.equal(backups().length, 1);
});

test('the id of a shared problem whose requests are set aside is not given to a new one, after a restart either', async t => {
  const problem = (id, title) => ({ id, title, plan: null, createdAt: '2026-11-10T10:00:00.000Z' });
  const { path, text, start } = setup(t, records => {
    records[1].problem = problem('problem-2', 'Общий принтер');
    Object.assign(records[2], { problem: problem('problem-7', 'Нет пропусков'), description: null });
    // Damaged links have no number to keep.
    records.push({ problem: 'problem-90' }, { problem: { id: 91 } }, { problem: { id: 'problem-9007199254740991' } }, { problem: null });
  });
  const merge = async app => {
    const free = app.store.list().filter(item => !item.problem && ['new', 'in_review', 'in_progress'].includes(item.status)).slice(0, 2);
    const response = await app.inject({ method: 'POST', url: '/problems', headers: { authorization: bearer('manager-1') },
      payload: { title: 'Новая общая проблема', complaintIds: free.map(item => item.id) } });
    assert.equal(response.statusCode, 201, response.body);
    return response.json().id;
  };
  const first = start(() => buildPlainApp()); await first.close();
  const next = start(() => buildPlainApp());
  assert.equal(await merge(next), 'problem-8');
  await next.close();
  // The repaired request goes back with its own problem.
  const repaired = { ...JSON.parse(text)[2], description: 'Исправленный текст.' };
  fs.writeFileSync(path, JSON.stringify([...JSON.parse(fs.readFileSync(path, 'utf8')), repaired]));
  const last = start(() => buildPlainApp()); t.after(() => last.close());
  const items = last.store.list().filter(item => item.problem);
  assert.deepEqual(items.filter(item => item.problem.id === 'problem-7').map(item => item.id), [repaired.id]);
  assert.equal(items.filter(item => item.problem.id === 'problem-8').length, 2);
});

test('numbers in the copies count without the file itself', async t => {
  const { path, start, backups } = setup(t, records => { Object.assign(records[2], { id: 'complaint-900', number: 'A-900', description: null }); });
  const first = start(() => buildPlainApp()); await first.close();
  assert.equal(backups().length, 1);
  fs.unlinkSync(path);
  const next = start(() => buildPlainApp()); t.after(() => next.close());
  assert.equal((await create(next)).json().number, 'A-901');
});

test('when the write after the copy fails, the API starts read-only and leaves no extra copies', async t => {
  const { dir, path, text, total, start, backups } = setup(t, records => { records[2].description = null; });
  const errors = t.mock.method(console, 'error', () => {});
  const write = fs.writeFileSync;
  const full = t.mock.method(fs, 'writeFileSync', (target, ...rest) => {
    if (String(target).endsWith('.tmp')) throw Object.assign(new Error('simulated full disk'), { code: 'ENOSPC' });
    return write(target, ...rest);
  });
  for (let n = 0; n < 2; n += 1) {
    const app = start(() => buildPlainApp()); await app.close();
    assert.deepEqual(backups(), []);
  }
  const app = start(() => buildPlainApp()); t.after(() => app.close());
  assert.equal(app.store.list().length, total - 1);
  assert.equal((await create(app)).statusCode, 500);
  assert.deepEqual(fs.readdirSync(dir).sort(), [basename(path), `${basename(path)}.directory.json`]);
  assert.equal(fs.readFileSync(path, 'utf8'), text);
  const log = JSON.parse(String(errors.mock.calls[0].arguments[0]));
  assert.deepEqual([log.code, log.errorCode, log.backupRemoved], ['PERSIST_WRITE_FAILED', 'ENOSPC', true]);
  full.mock.restore();
  assert.equal((await create(app)).statusCode, 201);
  assert.equal(fs.readFileSync(join(dir, backups()[0]), 'utf8'), text);
  assert.equal(backups().length, 1);
  assert.equal(JSON.parse(fs.readFileSync(path, 'utf8')).length, total);
});

test('deactivating a manager succeeds while the requests cannot be written', async t => {
  const { path, text, start } = setup(t, records => { records[2].description = null; });
  t.mock.method(console, 'error', () => {});
  t.mock.method(fs, 'copyFileSync', () => { throw Object.assign(new Error('simulated denied backup'), { code: 'EACCES' }); });
  const app = start(() => buildPlainApp()); t.after(() => app.close());
  const { assignee } = app.store.list().find(item => item.assignee && item.status === 'in_progress');
  const response = await app.inject({ method: 'PATCH', url: `/admin/users/${assignee.id}`,
    headers: { authorization: bearer('admin-1') }, payload: { active: false } });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().active, false);
  assert.equal(app.store.allUsers.find(user => user.id === assignee.id).active, false);
  assert.equal(fs.readFileSync(path, 'utf8'), text);
});
