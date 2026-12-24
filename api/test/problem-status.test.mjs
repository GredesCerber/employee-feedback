import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp, bearer } from '../../tests/fixtures/api.mjs';

// #363: a status change of a common problem is visible in all linked requests.
const call = (app, method, url, user, payload) => app.inject({ method, url, headers: { authorization: bearer(user) }, ...(payload ? { payload } : {}) });
const get = async (app, id, user = 'manager-1') => (await call(app, 'GET', `/complaints/${id}`, user)).json();
const setStatus = (app, id, status) => call(app, 'PATCH', `/complaints/${id}/status`, 'manager-1', { status });
const comment = (app, id, user, kind) => call(app, 'POST', `/complaints/${id}/comments`, user, { kind, text: 'Уточните, пожалуйста.' });
const decide = (app, id, outcome) => call(app, 'POST', `/complaints/${id}/decision`, 'manager-1', { outcome, explanation: 'Объяснение решения.' });
const undo = (app, id) => call(app, 'POST', `/complaints/${id}/undo`, 'manager-1');
const FROM_PROBLEM = 'Статус изменён в рамках общей проблемы.';

/** A fresh app with `count` new requests of employee-1; the first `linked` of them form one common problem. */
async function setup(t, count = 3, linked = count) {
  const app = buildApp(); t.after(() => app.close());
  const ids = [];
  for (let n = 0; n < count; n++) {
    const created = await call(app, 'POST', '/complaints', 'employee-1', { type: 'problem', categoryId: 'documents', description: `Не найти версию инструкции ${n}` });
    assert.equal(created.statusCode, 201);
    ids.push(created.json().id);
  }
  if (linked) {
    const merged = await call(app, 'POST', '/problems', 'manager-1', { title: 'Версии инструкций', complaintIds: ids.slice(0, linked) });
    assert.equal(merged.statusCode, 201);
  }
  return { app, ids };
}
const statuses = async (app, ids) => Promise.all(ids.map(async id => (await get(app, id)).status));

test('in_review and in_progress reach the linked requests, with a history event, list, card and notification for the author', async t => {
  const { app, ids } = await setup(t, 3, 2);
  assert.equal((await setStatus(app, ids[0], 'in_review')).statusCode, 200);
  assert.deepEqual(await statuses(app, ids), ['in_review', 'in_review', 'new'], 'a request outside the group is untouched');
  const card = await get(app, ids[1], 'employee-1');
  const event = card.history.at(-1);
  assert.deepEqual([event.kind, event.fromStatus, event.toStatus, event.text], ['status_changed', 'new', 'in_review', FROM_PROBLEM]);
  assert.equal(card.nextAction, 'Ответственный рассматривает обращение.');
  assert.equal((await setStatus(app, ids[0], 'in_progress')).statusCode, 200);
  const list = (await call(app, 'GET', '/complaints', 'employee-1')).json().items;
  assert.equal(list.find(item => item.id === ids[1]).status, 'in_progress');
  const notes = (await call(app, 'GET', '/notifications', 'employee-1')).json().items;
  assert.ok(notes.some(note => note.complaintId === ids[1] && note.message.includes('взято в работу')), JSON.stringify(notes));
});

test('a linked new request follows to in_progress through in_review', async t => {
  const { app, ids } = await setup(t, 3, 0);
  // The source is already in review before the merge, so the other member is still new.
  await setStatus(app, ids[0], 'in_review');
  await call(app, 'POST', '/problems', 'manager-1', { title: 'Версии инструкций', complaintIds: ids.slice(0, 2) });
  await setStatus(app, ids[0], 'in_progress');
  const member = await get(app, ids[1]);
  assert.equal(member.status, 'in_progress');
  assert.deepEqual(member.history.slice(-2).map(event => [event.fromStatus, event.toStatus]), [['new', 'in_review'], ['in_review', 'in_progress']]);
});

test('awaiting_clarification members are not overwritten; clarification stays per author', async t => {
  const { app, ids } = await setup(t, 3);
  assert.equal((await comment(app, ids[1], 'manager-1', 'clarification_request')).statusCode, 201);
  assert.deepEqual(await statuses(app, ids), ['new', 'awaiting_clarification', 'new']);
  await setStatus(app, ids[0], 'in_review');
  assert.deepEqual(await statuses(app, ids), ['in_review', 'awaiting_clarification', 'in_review']);
  await decide(app, ids[0], 'rejected');
  assert.deepEqual(await statuses(app, ids), ['rejected', 'awaiting_clarification', 'rejected']);
  await comment(app, ids[1], 'employee-1', 'clarification_response');
  assert.equal((await get(app, ids[1])).status, 'in_review');
});

test('the closed decision reaches the linked requests and finished members stay as they are', async t => {
  const { app, ids } = await setup(t, 3);
  await comment(app, ids[2], 'manager-1', 'clarification_request');
  await setStatus(app, ids[0], 'in_review');
  assert.equal((await decide(app, ids[0], 'closed')).statusCode, 201);
  assert.deepEqual(await statuses(app, ids), ['closed', 'closed', 'awaiting_clarification']);
  const closed = await get(app, ids[1]);
  assert.equal(closed.decision.outcome, 'closed');
  assert.match(closed.history.at(-1).text, /в рамках общей проблемы «Версии инструкций»/);
  await comment(app, ids[2], 'employee-1', 'clarification_response');
  const before = (await get(app, ids[1])).history.length;
  await setStatus(app, ids[2], 'in_progress');
  assert.deepEqual(await statuses(app, ids), ['closed', 'closed', 'in_progress']);
  assert.equal((await get(app, ids[1])).history.length, before);
});

test('undo restores the whole group, one level', async t => {
  const { app, ids } = await setup(t, 3);
  await setStatus(app, ids[0], 'in_review');
  const changed = await setStatus(app, ids[0], 'in_progress');
  assert.equal(changed.json().canUndo, true);
  assert.equal((await get(app, ids[1])).canUndo, false, 'a member has nothing of its own to undo');
  assert.equal((await undo(app, ids[1])).statusCode, 409);
  const undone = await undo(app, ids[0]);
  assert.equal(undone.statusCode, 200);
  assert.deepEqual(await statuses(app, ids), ['in_review', 'in_review', 'in_review']);
  const member = await get(app, ids[1]);
  assert.equal(member.history.at(-1).kind, 'undone');
  // The earlier group change is not undoable: it could leave the group half-changed.
  assert.equal(undone.json().canUndo, false);
  assert.equal((await undo(app, ids[0])).statusCode, 409);
});

test('undo of a change that skipped members restores only what it changed', async t => {
  const { app, ids } = await setup(t, 3);
  await comment(app, ids[2], 'manager-1', 'clarification_request');
  await setStatus(app, ids[0], 'in_review');
  assert.equal((await undo(app, ids[0])).statusCode, 200);
  assert.deepEqual(await statuses(app, ids), ['new', 'new', 'awaiting_clarification']);
});

test('undo is refused as a whole once a linked request has changed', async t => {
  const { app, ids } = await setup(t, 3);
  await setStatus(app, ids[0], 'in_review');
  await comment(app, ids[1], 'manager-1', 'clarification_request');
  assert.equal((await get(app, ids[0])).canUndo, false);
  assert.equal((await undo(app, ids[0])).statusCode, 409);
  assert.deepEqual(await statuses(app, ids), ['in_review', 'awaiting_clarification', 'in_review']);
});

test('derived escalation events do not take part in the group change or its undo', async t => {
  const { app, ids } = await setup(t, 3);
  const then = new Date(Date.now() - 400 * 3600000).toISOString();
  for (const id of ids) {
    const item = app.store.get(id);
    Object.assign(item, { createdAt: then, updatedAt: then, dueAt: new Date(Date.now() - 60 * 3600000).toISOString(),
      history: item.history.map(event => ({ ...event, createdAt: then })) });
    app.store.save(item);
  }
  const escalated = card => card.history.filter(event => event.kind === 'escalated').length;
  const before = await get(app, ids[1]);
  assert.ok(escalated(before) > 0 && before.escalationLevel === 2, JSON.stringify(before.history));
  const changed = await setStatus(app, ids[0], 'in_review');
  assert.equal(changed.json().canUndo, true);
  assert.deepEqual(await statuses(app, ids), ['in_review', 'in_review', 'in_review']);
  assert.equal((await undo(app, ids[0])).statusCode, 200);
  assert.deepEqual(await statuses(app, ids), ['new', 'new', 'new']);
  for (const id of ids) {
    assert.ok(app.store.get(id).history.every(event => event.kind !== 'escalated'), 'derived events are never stored');
  }
});

test('a group status change never moves a member backwards', async t => {
  const { app, ids } = await setup(t, 3);
  await setStatus(app, ids[1], 'in_review');
  await setStatus(app, ids[1], 'in_progress');
  // ids[1] took the whole group to in_progress; a later in_review on one request stays on that request.
  const lengths = async () => Promise.all(ids.map(async id => (await get(app, id)).history.length));
  const before = await lengths();
  const changed = await setStatus(app, ids[0], 'in_review');
  assert.equal(changed.statusCode, 200);
  assert.deepEqual(await statuses(app, ids), ['in_review', 'in_progress', 'in_progress']);
  assert.deepEqual((await lengths()).slice(1), before.slice(1));
  assert.equal((await undo(app, ids[0])).statusCode, 200);
  assert.deepEqual(await statuses(app, ids), ['in_progress', 'in_progress', 'in_progress']);
});

test('another manager cannot undo a group change', async t => {
  const { app, ids } = await setup(t, 2);
  await setStatus(app, ids[0], 'in_review');
  assert.equal((await get(app, ids[0], 'manager-2')).canUndo, false);
  assert.equal((await call(app, 'POST', `/complaints/${ids[0]}/undo`, 'manager-2')).statusCode, 409);
  assert.deepEqual(await statuses(app, ids), ['in_review', 'in_review']);
});

test('the undo window of a group change expires', async t => {
  const { app, ids } = await setup(t, 2);
  await setStatus(app, ids[0], 'in_review');
  const later = Date.now() + 601_000;
  t.mock.method(Date, 'now', () => later);
  const refused = await undo(app, ids[0]);
  assert.equal(refused.json().code, 'UNDO_EXPIRED');
  assert.deepEqual(await statuses(app, ids), ['in_review', 'in_review']);
});

test('after two group changes from different members only the latest is undone', async t => {
  const { app, ids } = await setup(t, 3);
  await setStatus(app, ids[0], 'in_review');
  await setStatus(app, ids[1], 'in_progress');
  assert.equal((await undo(app, ids[0])).statusCode, 409, 'the first change is no longer the latest');
  assert.equal((await undo(app, ids[1])).statusCode, 200);
  assert.deepEqual(await statuses(app, ids), ['in_review', 'in_review', 'in_review']);
  assert.equal((await undo(app, ids[0])).statusCode, 409);
});
