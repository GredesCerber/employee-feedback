import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp, bearer } from '../../tests/fixtures/api.mjs';

const call = (app, method, url, user, payload) => app.inject({ method, url, ...(user ? { headers: { authorization: bearer(user) } } : {}), ...(payload ? { payload } : {}) });

test('разделы администратора доступны только роли admin', async t => {
  const app = buildApp(); t.after(() => app.close());
  for (const user of ['employee-1', 'manager-1']) {
    assert.equal((await call(app, 'GET', '/admin/users', user)).statusCode, 403);
    assert.equal((await call(app, 'POST', '/admin/users', user, { name: 'Тест', role: 'employee', departmentId: 'sales' })).statusCode, 403);
    assert.equal((await call(app, 'PATCH', '/admin/users/employee-2', user, { active: false })).statusCode, 403);
    assert.equal((await call(app, 'PATCH', '/admin/categories/training', user, { dueInDays: 3 })).statusCode, 403);
  }
  assert.equal((await call(app, 'GET', '/admin/users')).statusCode, 401);
  assert.equal((await call(app, 'GET', '/admin/users', 'admin-1')).statusCode, 200);
});

test('новый участник регистрируется, входит, получает роль и деактивируется', async t => {
  const app = buildApp(); t.after(() => app.close());
  const created = await call(app, 'POST', '/admin/users', 'admin-1', { name: ' Новый Участник ', role: 'employee', departmentId: 'sales' });
  assert.equal(created.statusCode, 201);
  const user = created.json();
  assert.deepEqual([user.name, user.role, user.departmentId, user.active], ['Новый Участник', 'employee', 'sales', true]);
  assert.equal((await call(app, 'POST', '/admin/users', 'admin-1', { name: 'новый участник', role: 'manager', departmentId: 'sales' })).statusCode, 409, 'дубль ФИО');
  assert.equal((await call(app, 'POST', '/admin/users', 'admin-1', { name: 'Х', role: 'boss', departmentId: 'sales' })).statusCode, 422);
  assert.equal((await call(app, 'POST', '/admin/users', 'admin-1', { name: 'Х', role: 'employee', departmentId: 'nowhere' })).statusCode, 422);
  // Новый сотрудник подаёт обращение под своим именем.
  const sent = await call(app, 'POST', '/complaints', user.id, { type: 'problem', categoryId: 'cross_department', description: 'Проверка нового участника.' });
  assert.equal(sent.statusCode, 201);
  assert.equal(sent.json().author.id, user.id);
  // Смена роли действует сразу: теперь это руководитель и очередь ему доступна.
  const promoted = await call(app, 'PATCH', `/admin/users/${user.id}`, 'admin-1', { role: 'manager' });
  assert.equal(promoted.json().role, 'manager');
  assert.equal((await call(app, 'GET', '/complaints', user.id)).statusCode, 200);
  assert.ok((await call(app, 'GET', '/reference-data', 'manager-1')).json().assignees.some(item => item.id === user.id));
  // Деактивация: действовать нельзя, в справочнике ответственных нет.
  const off = await call(app, 'PATCH', `/admin/users/${user.id}`, 'admin-1', { active: false });
  assert.equal(off.json().active, false);
  assert.equal((await call(app, 'GET', '/complaints', user.id)).statusCode, 401);
  assert.equal((await call(app, 'GET', '/reference-data', 'manager-1')).json().assignees.some(item => item.id === user.id), false);
  assert.equal((await call(app, 'GET', '/admin/users', 'admin-1')).json().items.find(item => item.id === user.id).active, false);
  assert.equal((await call(app, 'PATCH', `/admin/users/${user.id}`, 'admin-1', { active: true })).json().active, true);
  assert.equal((await call(app, 'PATCH', '/admin/users/nobody', 'admin-1', { active: true })).statusCode, 404);
  assert.equal((await call(app, 'PATCH', `/admin/users/${user.id}`, 'admin-1', {})).statusCode, 422);
});

test('администратор не лишает себя прав и последнего админа не удалить', async t => {
  const app = buildApp(); t.after(() => app.close());
  assert.equal((await call(app, 'PATCH', '/admin/users/admin-1', 'admin-1', { role: 'employee' })).statusCode, 409);
  assert.equal((await call(app, 'PATCH', '/admin/users/admin-1', 'admin-1', { active: false })).statusCode, 409);
  const second = (await call(app, 'POST', '/admin/users', 'admin-1', { name: 'Второй админ', role: 'admin', departmentId: 'administration' })).json();
  assert.equal((await call(app, 'PATCH', `/admin/users/${second.id}`, second.id, { active: false })).statusCode, 409, 'сам себя');
  assert.equal((await call(app, 'PATCH', `/admin/users/${second.id}`, 'admin-1', { active: false })).statusCode, 200);
});

test('переименовать участника в уже занятое ФИО нельзя', async t => {
  const app = buildApp(); t.after(() => app.close());
  const add = async name => (await call(app, 'POST', '/admin/users', 'admin-1', { name, role: 'employee', departmentId: 'sales' })).json();
  const first = await add('Первый Участник'); const second = await add('Второй Участник');
  const rename = (name, rest = {}) => call(app, 'PATCH', `/admin/users/${second.id}`, 'admin-1', { name, ...rest });
  const taken = await rename(' первый участник ', { role: 'manager' });
  assert.equal(taken.statusCode, 409, taken.body);
  assert.equal(taken.json().code, 'CONFLICT');
  const stored = app.store.allUsers.find(user => user.id === second.id);
  assert.deepEqual([stored.name, stored.role], ['Второй Участник', 'employee'], 'отказ ничего не меняет');
  // ФИО деактивированного тоже занято, как и при регистрации.
  await call(app, 'PATCH', `/admin/users/${first.id}`, 'admin-1', { active: false });
  assert.equal((await rename('Первый Участник')).statusCode, 409);
  // Своё ФИО можно прислать снова или поправить в нём регистр, свободное — взять.
  assert.equal((await rename('ВТОРОЙ участник')).json().name, 'ВТОРОЙ участник');
  assert.equal((await rename('Третий Участник')).json().name, 'Третий Участник');
});

test('маршрутизация категории: ответственный и срок меняются и применяются к новым обращениям', async t => {
  const app = buildApp(); t.after(() => app.close());
  assert.equal((await call(app, 'PATCH', '/admin/categories/training', 'admin-1', { assigneeId: 'employee-1' })).statusCode, 422, 'не руководитель');
  assert.equal((await call(app, 'PATCH', '/admin/categories/training', 'admin-1', { dueInDays: 0 })).statusCode, 422);
  assert.equal((await call(app, 'PATCH', '/admin/categories/unknown', 'admin-1', { dueInDays: 5 })).statusCode, 404);
  const patched = await call(app, 'PATCH', '/admin/categories/cross_department', 'admin-1', { assigneeId: 'manager-2', dueInDays: 3 });
  assert.equal(patched.statusCode, 200);
  assert.deepEqual([patched.json().assigneeId, patched.json().dueInDays], ['manager-2', 3]);
  const sent = (await call(app, 'POST', '/complaints', 'employee-1', { type: 'problem', categoryId: 'cross_department', description: 'После смены правила.' })).json();
  assert.equal(sent.assignee.id, 'manager-2');
  // Руководитель, снятый с роли, освобождается от категорий: обращения идут в запасную очередь.
  await call(app, 'PATCH', '/admin/users/manager-2', 'admin-1', { role: 'employee' });
  const categories = (await call(app, 'GET', '/reference-data', 'admin-1')).json().categories;
  assert.equal(categories.find(item => item.id === 'cross_department').assigneeId, null);
  assert.equal((await call(app, 'PATCH', '/admin/categories/cross_department', 'admin-1', { assigneeId: null })).statusCode, 200);
});

for (const [name, patch] of [['деактивация', { active: false }], ['смена роли', { role: 'employee' }]]) {
  test(`${name} руководителя возвращает его открытые обращения в очередь без ответственного`, async t => {
    const app = buildApp(); t.after(() => app.close());
    const submit = async () => {
      const item = (await call(app, 'POST', '/complaints', 'employee-1', { type: 'problem', categoryId: 'no_rule', description: 'Обращение уходящего руководителя.' })).json();
      return (await call(app, 'PATCH', `/complaints/${item.id}/assignment`, 'manager-1', { assigneeId: 'manager-2' })).json();
    };
    const waiting = await submit(), closed = await submit();
    assert.equal(waiting.assignee.id, 'manager-2');
    await call(app, 'PATCH', `/complaints/${closed.id}/status`, 'manager-1', { status: 'in_review' });
    assert.equal((await call(app, 'POST', `/complaints/${closed.id}/decision`, 'manager-1', { outcome: 'closed', explanation: 'Решено.' })).statusCode, 201);
    const others = app.store.list().filter(item => item.assignee?.id !== 'manager-2');
    const seen = new Date().toISOString();
    await new Promise(resolve => setTimeout(resolve, 5));

    assert.equal((await call(app, 'PATCH', '/admin/users/manager-2', 'admin-1', patch)).statusCode, 200);
    const released = (await call(app, 'GET', `/complaints/${waiting.id}`, 'manager-1')).json();
    assert.equal(released.assignee, null);
    assert.deepEqual(released.routing, { queue: 'unassigned', reason: 'no_rule' });
    assert.equal(released.status, waiting.status);
    assert.equal(released.dueAt, waiting.dueAt);
    assert.equal(released.history.length, waiting.history.length + 1);
    assert.deepEqual([released.history.at(-1).kind, released.history.at(-1).actor], ['assigned', null]);
    assert.ok(app.store.list().every(item => item.assignee?.id !== 'manager-2' || item.closedAt !== null), 'открытых обращений за ним не осталось');
    assert.equal(app.store.get(closed.id).assignee.id, 'manager-2', 'завершённое обращение не меняется');
    for (const item of others) assert.deepEqual(app.store.get(item.id), item);
    // Лента другого руководителя: событие новее того, что он уже видел.
    const feed = (await call(app, 'GET', `/notifications?since=${encodeURIComponent(seen)}`, 'manager-1')).json();
    assert.ok(feed.items.some(event => event.kind === 'unassigned' && event.complaintId === waiting.id));
  });
}

for (const [name, patch] of [['деактивированному', { active: false }], ['снятому с роли', { role: 'employee' }]]) {
  test(`отмена назначения не возвращает обращение ${name} руководителю`, async t => {
    const app = buildApp(); t.after(() => app.close());
    const { id } = (await call(app, 'POST', '/complaints', 'employee-1', { type: 'problem', categoryId: 'no_rule', description: 'Обращение сменило ответственного.' })).json();
    await call(app, 'PATCH', `/complaints/${id}/assignment`, 'manager-1', { assigneeId: 'manager-2' });
    await call(app, 'PATCH', `/complaints/${id}/status`, 'manager-1', { status: 'in_review' });
    const taken = (await call(app, 'PATCH', `/complaints/${id}/assignment`, 'manager-1', { assigneeId: 'manager-1' })).json();
    assert.equal((await call(app, 'PATCH', '/admin/users/manager-2', 'admin-1', patch)).statusCode, 200);

    const undone = await call(app, 'POST', `/complaints/${id}/undo`, 'manager-1');
    assert.equal(undone.statusCode, 200, undone.body);
    const item = undone.json();
    assert.equal(item.assignee, null);
    assert.deepEqual(item.routing, { queue: 'unassigned', reason: 'no_rule' });
    assert.equal(item.nextAction, 'Ожидается назначение ответственного руководителем.');
    assert.equal(item.status, 'in_review');
    assert.deepEqual(item.history.slice(taken.history.length).map(event => [event.kind, event.actor?.id ?? null]), [['undone', 'manager-1'], ['assigned', null]]);
    assert.equal(new Set(item.history.map(event => event.id)).size, item.history.length);
    // Предыдущее действие тоже можно отменить, с тем же итогом.
    assert.equal(item.canUndo, true);
    const earlier = (await call(app, 'POST', `/complaints/${id}/undo`, 'manager-1')).json();
    assert.deepEqual([earlier.status, earlier.assignee, earlier.routing.queue], ['new', null, 'unassigned']);
  });
}
