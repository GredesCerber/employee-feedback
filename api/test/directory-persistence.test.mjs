import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp, buildHostedApp, bearer, dataset } from '../../tests/fixtures/api.mjs';
import { FilePersistence } from '../dist/persistence.js';
import { ComplaintStore } from '../dist/store.js';

const call = (app, method, url, user, payload) => app.inject({ method, url, headers: { authorization: bearer(user) }, ...(payload ? { payload } : {}) });

test('люди и правила маршрутизации, заведённые администратором, переживают перезапуск (файл)', async t => {
  const file = join(mkdtempSync(join(tmpdir(), 'directory-')), 'data.json');
  process.env.PERSIST_FILE = file;
  t.after(() => { delete process.env.PERSIST_FILE; });
  const first = buildApp();
  const created = (await call(first, 'POST', '/admin/users', 'admin-1', { name: 'Пётр Новиков', role: 'manager', departmentId: 'sales' })).json();
  assert.equal((await call(first, 'PATCH', '/admin/categories/training', 'admin-1', { assigneeId: created.id, dueInDays: 3 })).statusCode, 200);
  assert.equal((await call(first, 'PATCH', '/admin/users/employee-2', 'admin-1', { active: false })).statusCode, 200);
  await first.close();

  const second = buildApp();
  t.after(() => second.close());
  const users = (await call(second, 'GET', '/admin/users', 'admin-1')).json().items;
  assert.ok(users.some(user => user.id === created.id && user.role === 'manager'), 'созданный руководитель на месте');
  assert.equal(users.find(user => user.id === 'employee-2').active, false);
  const categories = (await call(second, 'GET', '/reference-data', created.id)).json().categories;
  const training = categories.find(category => category.id === 'training');
  assert.equal(training.assigneeId, created.id);
  assert.equal(training.dueInDays, 3);
  assert.equal((await call(second, 'GET', '/complaints', created.id)).statusCode, 200, 'новый руководитель работает с очередью');
});

test('каталог людей пишется в базу и читается при старте (поддельная БД)', async () => {
  const saved = [];
  let stored = null;
  const database = {
    async load() { return []; }, async save() {}, async close() {},
    async loadDirectory() { return stored; },
    async saveDirectory(snapshot) { saved.push(snapshot); stored = snapshot; },
  };
  const store = new ComplaintStore(undefined, database);
  await store.hydrate();
  const user = store.addUser({ name: 'Анна Руководитель', role: 'manager', departmentId: 'sales' });
  await store.flush();
  assert.ok(stored.users.some(item => item.id === user.id));
  const restarted = new ComplaintStore(undefined, database);
  await restarted.hydrate();
  assert.ok(restarted.users.some(item => item.id === user.id), 'после перезапуска человек на месте');
});

const openOf = (items, id) => items.filter(item => item.assignee?.id === id && item.closedAt === null);

test('при запуске открытые обращения недоступного руководителя возвращаются в очередь (файл)', async t => {
  process.env.PERSIST_FILE = join(mkdtempSync(join(tmpdir(), 'release-')), 'data.json');
  t.after(() => { delete process.env.PERSIST_FILE; });
  const first = buildApp();
  const stuck = openOf(first.store.list(), 'manager-2').map(item => item.id);
  assert.ok(stuck.length > 0);
  // Каталог записан, а обращения записать не удалось.
  const failure = t.mock.method(FilePersistence.prototype, 'save', () => { throw new Error('simulated disk failure'); });
  assert.equal((await call(first, 'PATCH', '/admin/users/manager-2', 'admin-1', { active: false })).statusCode, 500);
  failure.mock.restore();
  assert.equal(openOf(first.store.list(), 'manager-2').length, stuck.length);
  await first.close();

  const second = buildApp();
  const after = second.store.list();
  await second.close();
  assert.equal(openOf(after, 'manager-2').length, 0);
  for (const id of stuck) {
    const item = after.find(entry => entry.id === id);
    assert.deepEqual(item.routing, { queue: 'unassigned', reason: 'no_rule' });
    assert.deepEqual([item.history.at(-1).kind, item.history.at(-1).actor], ['assigned', null]);
  }
  const third = buildApp();
  t.after(() => third.close());
  assert.deepEqual(third.store.list(), after, 'следующий запуск ничего не меняет');
});

test('при запуске открытые обращения недоступного руководителя возвращаются в очередь (база)', async () => {
  const { users, categories, complaints } = dataset();
  const rows = new Map(complaints.map(item => [item.id, item]));
  // Бывший руководитель сменил роль; человека, которого в каталоге нет, запуск не трогает.
  const demoted = users.map(user => user.id === 'manager-2' ? { ...user, role: 'employee' } : user);
  const unknown = openOf(complaints, 'manager-1')[0];
  unknown.assignee = { ...unknown.assignee, id: 'manager-99' };
  let writes = 0;
  const database = {
    async load() { return structuredClone([...rows.values()]); }, async close() {},
    async save(item) { writes += 1; rows.set(item.id, structuredClone(item)); },
    async loadDirectory() { return { users: demoted, inactive: [], categories }; }, async saveDirectory() {},
  };
  const stuck = openOf(complaints, 'manager-2').length;
  assert.ok(stuck > 0);
  await (await buildHostedApp({}, { database })).close();
  assert.equal(writes, stuck);
  assert.equal(openOf([...rows.values()], 'manager-2').length, 0);
  assert.equal(rows.get(unknown.id).assignee.id, 'manager-99');
  await (await buildHostedApp({}, { database })).close();
  assert.equal(writes, stuck, 'следующий запуск ничего не записывает');
});
