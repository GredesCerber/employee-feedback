import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp, bearer } from '../../tests/fixtures/api.mjs';

const send = (app, method, url, headers, payload) => app.inject({ method, url, headers, ...(payload ? { payload } : {}) });

test('вход по паролю: токен открывает сессию, неверный пароль даёт 401', async t => {
  const app = buildApp(); t.after(() => app.close());
  app.store.setPassword('manager-1', 'Stored-password-1');
  assert.equal((await send(app, 'POST', '/auth/login', {}, { login: 'manager-1', password: 'wrong-password' })).statusCode, 401);
  assert.equal((await send(app, 'POST', '/auth/login', {}, { login: 'nobody', password: 'Stored-password-1' })).statusCode, 401);
  const name = app.store.users.find(user => user.id === 'manager-1').name;
  const ok = await send(app, 'POST', '/auth/login', {}, { login: name, password: 'Stored-password-1' });
  assert.equal(ok.statusCode, 200, 'вход по имени');
  assert.equal(ok.json().user.id, 'manager-1');
  const byId = (await send(app, 'POST', '/auth/login', {}, { login: 'manager-1', password: 'Stored-password-1' })).json();
  assert.equal(byId.user.role, 'manager');
  const me = await send(app, 'GET', '/session', { authorization: `Bearer ${byId.token}` });
  assert.equal(me.statusCode, 200);
  assert.equal(me.json().id, 'manager-1');
  assert.equal((await send(app, 'GET', '/session', { authorization: `Bearer ${byId.token}x` })).statusCode, 401, 'подделанный токен');
});

test('администратор задаёт пароль человеку; журнал фиксирует вход, выход и действия', async t => {
  const app = buildApp(); t.after(() => app.close());
  const admin = { authorization: bearer('admin-1') };
  const created = (await send(app, 'POST', '/admin/users', admin, { name: 'Ирина Смирнова', role: 'employee', departmentId: 'sales', password: 'secret-pass-1' })).json();
  assert.equal(created.password, undefined, 'пароль не возвращается');
  assert.equal((await send(app, 'POST', '/auth/login', {}, { login: created.id, password: 'secret-pass-2' })).statusCode, 401, 'чужой пароль не подходит новой учётке');
  const login = await send(app, 'POST', '/auth/login', {}, { login: 'ирина смирнова', password: 'secret-pass-1' });
  assert.equal(login.statusCode, 200);
  const auth = { authorization: `Bearer ${login.json().token}` };
  const sent = await send(app, 'POST', '/complaints', auth, { type: 'problem', categoryId: 'cross_department', description: 'Проверка журнала действий для нового сотрудника.' });
  assert.equal(sent.statusCode, 201);
  assert.equal((await send(app, 'POST', '/auth/logout', auth, {})).statusCode, 200);
  assert.equal((await send(app, 'GET', '/admin/audit', auth)).statusCode, 403, 'журнал только для администратора');
  const items = (await send(app, 'GET', '/admin/audit?limit=50', admin)).json().items;
  const actions = items.filter(item => item.actorId === created.id).map(item => item.action);
  for (const wanted of ['Вход', 'Подал обращение', 'Выход']) assert.ok(actions.includes(wanted), `в журнале есть «${wanted}»`);
  assert.ok(items.some(item => item.action === 'Создал пользователя' && item.actorId === 'admin-1'));
  assert.ok(items.every(item => !JSON.stringify(item).includes('secret-pass-1')), 'пароль не попадает в журнал');
});

test('журнал не связывает человека и номер с анонимным обращением', async t => {
  const app = buildApp(); t.after(() => app.close());
  const sent = (await send(app, 'POST', '/complaints', { authorization: bearer('employee-1') }, { type: 'problem', categoryId: 'cross_department', description: 'Анонимное обращение для журнала.', anonymous: true })).json();
  const text = JSON.stringify((await send(app, 'GET', '/admin/audit', { authorization: bearer('admin-1') })).json());
  assert.ok(!text.includes(sent.id) && !text.includes(sent.number) && !text.includes('Сотрудник закупок'));
  assert.ok(text.includes('анонимное обращение'));
});
