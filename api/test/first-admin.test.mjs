import { syncBuiltinESMExports } from 'node:module';
// A new installation is empty; the first administrator comes from ADMIN_PASSWORD. Stored data is never overwritten.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildApp, buildHostedApp } from '../dist/app.js';
import { issueToken } from '../dist/auth-token.js';
import { ensureFirstAdmin } from '../dist/first-admin.js';
import { ComplaintStore } from '../dist/store.js';
import { dataset } from '../../tests/fixtures/dataset.mjs';

const PASSWORD = 'First-password-1';
const login = (app, id, password = PASSWORD) => app.inject({ method: 'POST', url: '/auth/login', payload: { login: id, password } });
const as = id => ({ authorization: `Bearer ${issueToken(id)}` });

function setEnv(t, name, value) {
  const previous = process.env[name];
  t.after(() => previous === undefined ? delete process.env[name] : process.env[name] = previous);
  if (value === undefined) delete process.env[name]; else process.env[name] = value;
}
/** A temporary PERSIST_FILE, set for the whole test. */
function persistFile(t) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'ef-admin-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'snapshot.json');
  setEnv(t, 'PERSIST_FILE', path);
  return { dir, path, directory: `${path}.directory.json` };
}
function emptyApp(t, extra) {
  const app = buildApp({}, extra);
  t.after(() => app.close());
  return app;
}
function fakeDatabase({ rows = [], directory = null } = {}) {
  const state = { saved: [], directories: [] };
  return Object.assign(state, {
    load: async () => structuredClone(rows),
    save: async item => { state.saved.push(item); },
    loadDirectory: async () => structuredClone(directory),
    saveDirectory: async snapshot => { state.directories.push(snapshot); },
    close: async () => {},
  });
}
/** Complaints as earlier versions stored them. */
const oldComplaints = () => dataset().complaints.slice(0, 3).map(item => ({ ...item, simulated: true,
  attachments: [{ name: 'photo.png', mediaType: 'image/png', sizeBytes: 10, isPlaceholder: true }],
  history: item.history.map(event => ({ ...event, simulated: true })) }));
async function assertNoRemovedFields(app, admin) {
  const manager = app.store.addUser({ name: 'Читатель', role: 'manager', departmentId: 'sales' });
  const list = await app.inject({ url: '/complaints?limit=100', headers: as(manager.id) });
  assert.equal(list.statusCode, 200, list.body);
  assert.equal(list.json().total, 3, admin);
  const card = await app.inject({ url: '/complaints/complaint-1', headers: as(manager.id) });
  assert.equal(card.statusCode, 200, card.body);
  for (const response of [list, card]) assert.doesNotMatch(response.body, /"(simulated|attachments)"/);
}

test('an empty installation has no users or complaints, default categories without assignees and departments', t => {
  setEnv(t, 'PERSIST_FILE', undefined);
  const app = emptyApp(t);
  assert.deepEqual(app.store.users, []);
  assert.deepEqual(app.store.list(), []);
  const { categories, departments, assignees } = app.store.referenceData;
  assert.equal(categories.length, 18);
  assert.ok(categories.every(category => category.assigneeId === null));
  assert.equal(departments.length, 6);
  assert.deepEqual(assignees, []);
});

test('the first administrator can sign in and create a user', async t => {
  setEnv(t, 'PERSIST_FILE', undefined);
  setEnv(t, 'ADMIN_PASSWORD', PASSWORD);
  const app = emptyApp(t);
  const admin = ensureFirstAdmin(app.store);
  assert.equal(admin.state, 'created');
  const signedIn = await login(app, admin.login);
  assert.equal(signedIn.statusCode, 200, signedIn.body);
  assert.equal(signedIn.json().user.role, 'admin');
  const created = await app.inject({ method: 'POST', url: '/admin/users', headers: { authorization: `Bearer ${signedIn.json().token}` },
    payload: { name: 'Первый сотрудник', role: 'employee', departmentId: 'sales' } });
  assert.equal(created.statusCode, 201, created.body);
  assert.equal(app.store.users.length, 2);
});

test('an administrator with a password is left alone even when ADMIN_PASSWORD differs', async t => {
  setEnv(t, 'PERSIST_FILE', undefined);
  const app = emptyApp(t);
  const { login: id } = ensureFirstAdmin(app.store, PASSWORD);
  const before = app.store.allUsers;
  assert.deepEqual(ensureFirstAdmin(app.store, 'Another-password-2'), { state: 'exists' });
  assert.deepEqual(app.store.allUsers, before);
  assert.equal((await login(app, id)).statusCode, 200);
  assert.equal((await login(app, id, 'Another-password-2')).statusCode, 401);
});

for (const [name, patch] of [['demoted', { role: 'employee' }], ['deactivated', { active: false }]]) {
  test(`a ${name} admin-1 is left as is and the new administrator gets another id`, async t => {
    setEnv(t, 'PERSIST_FILE', undefined);
    const users = dataset().users.filter(user => user.id === 'admin-1');
    const app = emptyApp(t, { initialData: { users, categories: dataset().categories, complaints: [] } });
    app.store.setPassword('admin-1', 'Previous-password-1');
    app.store.updateUser('admin-1', patch);
    const before = app.store.allUsers.find(user => user.id === 'admin-1');
    const admin = ensureFirstAdmin(app.store, PASSWORD);
    assert.equal(admin.state, 'created');
    assert.notEqual(admin.login, 'admin-1');
    assert.deepEqual(app.store.allUsers.find(user => user.id === 'admin-1'), before);
    assert.ok(app.store.verifyPassword('admin-1', 'Previous-password-1'));
    assert.equal(app.store.verifyPassword('admin-1', PASSWORD), false);
    assert.equal((await login(app, admin.login)).statusCode, 200);
  });
}

test('without ADMIN_PASSWORD nobody is created, and a 7-character password is an error', t => {
  setEnv(t, 'PERSIST_FILE', undefined);
  setEnv(t, 'ADMIN_PASSWORD', undefined);
  const app = emptyApp(t);
  assert.deepEqual(ensureFirstAdmin(app.store), { state: 'missing' });
  assert.deepEqual(app.store.allUsers, []);
  assert.throws(() => ensureFirstAdmin(app.store, 'seven77'), /ADMIN_PASSWORD/);
  assert.deepEqual(app.store.allUsers, []);
});

test('a new user never gets the id of an author or assignee in stored complaints', t => {
  const { path, directory } = persistFile(t);
  const complaints = dataset().complaints;
  complaints[0].assignee = { ...complaints[0].assignee, id: 'admin-1' };
  fs.writeFileSync(path, JSON.stringify(complaints));
  assert.equal(fs.existsSync(directory), false);
  const used = new Set(complaints.flatMap(item => [item.author.id, item.assignee.id]));
  const app = emptyApp(t);
  assert.equal(app.store.list().length, complaints.length);
  const admin = ensureFirstAdmin(app.store, PASSWORD);
  assert.equal(admin.state, 'created');
  assert.ok(!used.has(admin.login), admin.login);
  const ids = [admin.login];
  for (const role of ['employee', 'manager']) {
    for (let n = 0; n < 12; n++) ids.push(app.store.addUser({ name: `Новый ${role} ${n}`, role, departmentId: 'sales' }).id);
  }
  assert.deepEqual(ids.filter(id => used.has(id)), []);
  assert.equal(new Set(ids).size, ids.length);
});

test('file mode: the administrator and their password survive a restart', async t => {
  persistFile(t);
  const first = buildApp();
  const { login: id } = ensureFirstAdmin(first.store, PASSWORD);
  await first.close();
  const second = emptyApp(t);
  assert.deepEqual(ensureFirstAdmin(second.store, 'Another-password-2'), { state: 'exists' });
  assert.equal(second.store.users.length, 1);
  assert.equal((await login(second, id)).statusCode, 200);
});

const damaged = { 'broken JSON': '{"users":[', 'JSON of a wrong shape': '{"users":"nobody","categories":[],"inactive":[]}' };
for (const [name, content] of Object.entries(damaged)) {
  test(`file mode: a damaged directory (${name}) stops the start and stays byte for byte`, t => {
    const { directory } = persistFile(t);
    fs.writeFileSync(directory, content);
    assert.throws(() => buildApp(), /damaged/);
    assert.equal(fs.readFileSync(directory, 'utf8'), content);
  });
}

test('a database directory row of a wrong shape stops the start and is not overwritten', async t => {
  setEnv(t, 'PERSIST_FILE', undefined);
  const database = fakeDatabase({ directory: { users: [{ id: 'admin-1' }], categories: [], inactive: [] } });
  await assert.rejects(new ComplaintStore(undefined, database).hydrate(), /damaged/);
  await assert.rejects(buildHostedApp({}, { database }), /damaged/);
  assert.deepEqual(database.directories, []);
  assert.deepEqual(database.saved, []);
});

test('a snapshot with removed fields loads without a backup and responses do not contain them', async t => {
  const { dir, path } = persistFile(t);
  fs.writeFileSync(path, JSON.stringify(oldComplaints()));
  const warnings = t.mock.method(process, 'emitWarning', () => {});
  const app = emptyApp(t);
  assert.equal(warnings.mock.callCount(), 0);
  assert.deepEqual(fs.readdirSync(dir).filter(name => name.includes('.bak')), []);
  await assertNoRemovedFields(app, 'file');
});

test('database rows with removed fields load and responses do not contain them', async t => {
  setEnv(t, 'PERSIST_FILE', undefined);
  const app = await buildHostedApp({}, { database: fakeDatabase({ rows: oldComplaints() }) });
  t.after(() => app.close());
  await assertNoRemovedFields(app, 'database');
});

test('file mode: a change that cannot be saved is an error and is undone', async t => {
  const { directory } = persistFile(t);
  const app = emptyApp(t);
  const { login: id } = ensureFirstAdmin(app.store, PASSWORD);
  const { token } = (await login(app, id)).json();
  const headers = { authorization: `Bearer ${token}` };
  const saved = fs.readFileSync(directory, 'utf8');
  const before = app.store.allUsers;
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => { if (String(to) === directory) throw new Error('disk full'); return rename(from, to); });
  syncBuiltinESMExports();
  const created = await app.inject({ method: 'POST', url: '/admin/users', headers, payload: { name: 'Новый', role: 'manager', departmentId: 'sales', password: PASSWORD } });
  assert.equal(created.statusCode, 500, created.body);
  const changed = await app.inject({ method: 'PATCH', url: `/admin/users/${id}`, headers, payload: { password: 'Another-password-2', name: 'Другое имя' } });
  assert.equal(changed.statusCode, 500);
  assert.equal((await app.inject({ method: 'PATCH', url: '/admin/categories/it', headers, payload: { dueInDays: 3 } })).statusCode, 500);
  t.mock.restoreAll(); syncBuiltinESMExports();
  assert.deepEqual(app.store.allUsers, before);
  assert.equal(app.store.referenceData.categories.find(item => item.id === 'it').dueInDays, 7);
  assert.equal((await login(app, id)).statusCode, 200, 'прежний пароль действует');
  assert.equal(fs.readFileSync(directory, 'utf8'), saved);
});

test('the first administrator does not share a name with an older account', async t => {
  const app = emptyApp(t);
  app.store.addUser({ name: 'Администратор', role: 'employee', departmentId: 'sales', password: 'Employee-password' });
  const { login: id } = ensureFirstAdmin(app.store, PASSWORD);
  assert.equal(app.store.users.find(user => user.id === id).name, 'Администратор 2');
  assert.equal((await login(app, 'Администратор 2')).statusCode, 200);
});
