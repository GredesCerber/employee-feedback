// #413 + #364: escalation is derived on read from the due date and history; nothing is stored.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { buildApp, bearer } from '../fixtures/api.mjs';
import { escalationEvents, escalationOf } from '../../api/dist/escalation.js';

const requireApi = createRequire(new URL('../../api/package.json', import.meta.url));
const Ajv = requireApi('ajv/dist/2020.js').default;
const ajv = new Ajv({ strict: false });
requireApi('ajv-formats').default(ajv);
const contract = JSON.parse(readFileSync(new URL('../../contracts/api.yaml', import.meta.url), 'utf8'));
ajv.addSchema(contract, 'contract');
function valid(name, value) {
  const validate = ajv.getSchema(`contract#/components/schemas/${name}`);
  assert.ok(validate(value), `${name}: ${JSON.stringify(validate.errors)}`);
}

const HOUR = 3600000;
const start = Date.parse('2026-11-02T00:00:00Z');
const iso = ms => new Date(ms).toISOString();
const at = hours => iso(start + hours * HOUR);
const event = (hours, toStatus = null) => ({ id: `e-${hours}`, kind: toStatus ? 'status_changed' : 'commented',
  actor: null, createdAt: at(hours), fromStatus: null, toStatus, text: 'x' });
/** A complaint created at `start`; far due date unless overridden. */
const complaint = (changes = {}) => ({ id: 'complaint-x', number: 'A-900', status: 'new', createdAt: at(0), updatedAt: at(0),
  dueAt: at(10_000), closedAt: null, firstResponseAt: null, history: [event(0, 'new')], ...changes });
const levels = (item, hours) => escalationOf(item, start + hours * HOUR).level;

function env(t, name, value) {
  const previous = process.env[name];
  if (value === undefined) delete process.env[name]; else process.env[name] = value;
  t.after(() => { if (previous === undefined) delete process.env[name]; else process.env[name] = previous; });
}

test('#413 overdue levels change exactly at 1, 48 and 120 hours', t => {
  env(t, 'ESCALATION_INACTIVITY_H', '100000');
  const item = complaint({ dueAt: at(0) });
  assert.deepEqual([0, 0.999, 1, 47, 48, 119, 120, 500].map(h => levels(item, h)), [0, 0, 1, 1, 2, 2, 3, 3]);
  assert.equal(escalationOf(item, start).reason, null);
  assert.ok(escalationOf(item, start + 48 * HOUR).reason);
  assert.deepEqual(escalationEvents(item, start + 121 * HOUR).map(e => [e.level, e.at]), [[1, at(1)], [2, at(48)], [3, at(120)]]);
});

test('#413 no action for the threshold (default 120 h) escalates to level 2', t => {
  env(t, 'ESCALATION_INACTIVITY_H', undefined);
  const item = complaint();
  assert.equal(levels(item, 119.999), 0);
  assert.equal(levels(item, 120), 2);
  assert.deepEqual(escalationEvents(item, start + 500 * HOUR).map(e => [e.level, e.at]), [[2, at(120)]]);
});

/** Seven days to the deadline, the usual dueInDays; the threshold is the default one. */
const week = changes => complaint({ dueAt: at(168), ...changes });
const aroundDeadline = [-49, -47, 0, 1, 47, 48, 120];

test('#413 untouched request: inactivity warns before the deadline, the overdue ladder rules after it', t => {
  env(t, 'ESCALATION_INACTIVITY_H', undefined);
  assert.deepEqual(aroundDeadline.map(h => levels(week(), 168 + h)), [0, 2, 2, 2, 2, 2, 3]);
  const events = escalationEvents(week(), start + 288 * HOUR);
  assert.deepEqual(events.map(e => [e.level, e.at]), [[2, at(120)], [1, at(169)], [2, at(216)], [3, at(288)]]);
  assert.equal(new Set(events.map(e => `${e.level} ${e.reason}`)).size, events.length);
});

test('#413 an action on day 4 leaves only the overdue ladder', t => {
  env(t, 'ESCALATION_INACTIVITY_H', undefined);
  const item = week({ updatedAt: at(96), history: [event(0, 'new'), event(96)] });
  assert.deepEqual(aroundDeadline.map(h => levels(item, 168 + h)), [0, 0, 0, 1, 1, 2, 3]);
  assert.deepEqual(escalationEvents(item, start + 288 * HOUR).map(e => [e.level, e.at]), [[1, at(169)], [2, at(216)], [3, at(288)]]);
});

test('#413 an inactivity crossing at or after the deadline is dropped', t => {
  env(t, 'ESCALATION_INACTIVITY_H', undefined);
  for (const due of [120, 100]) {
    const item = complaint({ dueAt: at(due) });
    assert.deepEqual(escalationEvents(item, start + 130 * HOUR).map(e => e.level), [1], String(due));
    assert.equal(levels(item, 130), 1, String(due));
  }
  assert.equal(levels(complaint({ dueAt: at(121) }), 120), 2);
});

test('#364 ESCALATION_INACTIVITY_H overrides the threshold; junk falls back to 120', t => {
  env(t, 'ESCALATION_INACTIVITY_H', '5');
  assert.equal(levels(complaint(), 4.9), 0);
  assert.equal(levels(complaint(), 5), 2);
  for (const junk of ['0', '-3', 'abc', '', '1.5']) {
    process.env.ESCALATION_INACTIVITY_H = junk;
    assert.equal(levels(complaint(), 119), 0, junk);
    assert.equal(levels(complaint(), 120), 2, junk);
  }
});

test('#413 an action ends the inactivity level; the crossing stays in the history', t => {
  env(t, 'ESCALATION_INACTIVITY_H', undefined);
  const before = escalationEvents(complaint(), start + 180 * HOUR);
  assert.equal(levels(complaint(), 180), 2);
  const actions = {
    comment: complaint({ updatedAt: at(180), history: [event(0, 'new'), event(180)] }),
    status: complaint({ status: 'in_review', updatedAt: at(180), history: [event(0, 'new'), event(180, 'in_review')] }),
  };
  for (const [name, acted] of Object.entries(actions)) {
    assert.equal(levels(acted, 181), 0, name);
    assert.equal(escalationOf(acted, start + 181 * HOUR).reason, null, name);
    assert.deepEqual(escalationEvents(acted, start + 181 * HOUR), before, name);
    assert.equal(levels(acted, 180 + 120), 2, `${name}: silent again`);
  }
});

test('#413 overdue levels do not drop after an action', t => {
  env(t, 'ESCALATION_INACTIVITY_H', undefined);
  for (const [overdue, expected] of [[1, 1], [48, 2], [120, 3]]) {
    const acted = complaint({ dueAt: at(200 - overdue), updatedAt: at(200), history: [event(0, 'new'), event(200)] });
    assert.equal(levels(acted, 200), expected, String(overdue));
  }
  // Silence on top of a one-hour delay is level 2; acting returns to the overdue level 1.
  assert.equal(levels(complaint({ dueAt: at(179) }), 180), 2);
  assert.equal(levels(complaint({ dueAt: at(179), updatedAt: at(180), history: [event(0, 'new'), event(180)] }), 180), 1);
});

test('#413 activity recorded only in updatedAt or firstResponseAt counts and keeps the crossing stable', t => {
  env(t, 'ESCALATION_INACTIVITY_H', undefined);
  const seeded = complaint({ status: 'in_review', firstResponseAt: at(6), updatedAt: at(6), history: [event(0, 'in_review')] });
  assert.equal(levels(seeded, 125), 0);
  const [crossing] = escalationEvents(seeded, start + 180 * HOUR);
  assert.equal(crossing.at, at(126));
  const acted = { ...seeded, updatedAt: at(190), history: [...seeded.history, event(190, 'in_progress')] };
  assert.equal(escalationEvents(acted, start + 191 * HOUR)[0].at, at(126));
});

test('#413 time spent waiting for the author is not inactivity', t => {
  env(t, 'ESCALATION_INACTIVITY_H', undefined);
  const waiting = complaint({ status: 'awaiting_clarification', updatedAt: at(1),
    history: [event(0, 'new'), event(1), event(1, 'awaiting_clarification')] });
  assert.deepEqual(escalationEvents(waiting, start + 500 * HOUR), []);
  const answered = complaint({ status: 'in_review', updatedAt: at(300),
    history: [...waiting.history, event(300), event(300, 'in_review')] });
  assert.equal(levels(answered, 419), 0);
  assert.deepEqual(escalationEvents(answered, start + 500 * HOUR).map(e => e.at), [at(420)]);
});

test('#413 closed requests have level 0 and no crossings after closing', t => {
  env(t, 'ESCALATION_INACTIVITY_H', undefined);
  const closed = complaint({ status: 'closed', dueAt: at(24), updatedAt: at(180), closedAt: at(180),
    history: [event(0, 'new'), event(180, 'closed')] });
  assert.equal(levels(closed, 1000), 0);
  assert.deepEqual(escalationEvents(closed, start + 1000 * HOUR).map(e => [e.level, e.at]),
    [[1, at(25)], [2, at(72)], [3, at(144)]]);
});

const req = (app, method, url, payload, user = 'manager-1') => app.inject({ method, url,
  headers: { authorization: bearer(user) }, ...(payload === undefined ? {} : { payload }) });
/** An app with one request that is `ageHours` old, untouched, and overdue by `overdueHours`. */
async function stale(t, ageHours, overdueHours, categoryId = 'cross_department') {
  env(t, 'ESCALATION_INACTIVITY_H', undefined);
  env(t, 'PERSIST_FILE', undefined);
  const app = buildApp();
  t.after(() => app.close());
  const created = await req(app, 'POST', '/complaints', { type: 'problem', categoryId, description: 'Проверка эскалации.' }, 'employee-1');
  assert.equal(created.statusCode, 201, created.body);
  const item = app.store.get(created.json().id);
  const then = iso(Date.now() - ageHours * HOUR);
  Object.assign(item, { createdAt: then, updatedAt: then, dueAt: iso(Date.now() - overdueHours * HOUR),
    history: item.history.map(entry => ({ ...entry, createdAt: then })) });
  app.store.save(item);
  return { app, id: item.id };
}
const card = async (app, id, user = 'manager-1') => {
  const response = await req(app, 'GET', `/complaints/${id}`, undefined, user);
  assert.equal(response.statusCode, 200, response.body);
  const body = response.json();
  valid('Complaint', body);
  return body;
};
const escalatedEvents = body => body.history.filter(entry => entry.kind === 'escalated');

test('#413 the API returns the level and merged history events without storing them', async t => {
  const { app, id } = await stale(t, 200, 50);
  const stored = structuredClone(app.store.list());
  const body = await card(app, id);
  assert.equal(body.escalationLevel, 2);
  assert.ok(body.escalationReason);
  const events = escalatedEvents(body);
  assert.equal(events.length, 2);
  for (const entry of events) {
    assert.match(entry.id, new RegExp(`^${id}-escalation-2-\\d+$`));
    assert.equal(entry.actor, null);
    assert.ok(!('simulated' in entry));
  }
  assert.equal(new Set(body.history.map(entry => entry.id)).size, body.history.length);
  const times = body.history.map(entry => Date.parse(entry.createdAt));
  assert.deepEqual(times, [...times].sort((a, b) => a - b));
  assert.deepEqual(escalatedEvents(await card(app, id)), events);
  assert.deepEqual(escalatedEvents(await card(app, id, 'employee-1')), events);
  const list = (await req(app, 'GET', '/complaints?limit=100')).json();
  valid('ComplaintList', list);
  assert.equal(list.items.find(item => item.id === id).escalationLevel, 2);
  await req(app, 'GET', '/notifications');
  await req(app, 'GET', '/analytics/trends');
  await req(app, 'GET', '/summary', undefined, 'admin-1');
  assert.deepEqual(app.store.list(), stored);
});

test('#413 managers get one notification per crossing, employees get none', async t => {
  const { app, id } = await stale(t, 300, 130);
  const feed = async user => {
    const body = (await req(app, 'GET', '/notifications', undefined, user)).json();
    valid('NotificationList', body);
    return body.items.filter(entry => entry.complaintId === id && entry.kind === 'escalated');
  };
  const events = await feed('manager-1');
  const history = escalatedEvents(await card(app, id));
  assert.equal(events.length, history.length);
  assert.deepEqual(events.map(e => e.createdAt).sort(), history.map(e => e.createdAt).sort());
  assert.equal(new Set(events.map(e => e.id)).size, 3);
  for (const entry of events) {
    assert.ok(!('simulated' in entry) && !('disclaimer' in entry));
    assert.equal(entry.href, `/queue/${id}`);
  }
  assert.deepEqual(await feed('manager-1'), events);
  assert.equal(new Set(events.map(e => e.message)).size, 3, 'inactivity and overdue are worded differently');
  assert.equal(events.filter(e => e.message.includes('долго без действий')).length, 1);
  assert.deepEqual(await feed('manager-2'), [], 'assigned to another manager');
  assert.deepEqual(await feed('employee-1'), []);
});

test('#413 an unassigned escalation reaches every manager; a closed request notifies nobody', async t => {
  const { app, id } = await stale(t, 200, -100, 'no_rule');
  const escalated = async () => (await req(app, 'GET', '/notifications', undefined, 'manager-2')).json()
    .items.filter(entry => entry.complaintId === id && entry.kind === 'escalated');
  assert.equal((await escalated()).length, 1);
  assert.equal((await req(app, 'PATCH', `/complaints/${id}/status`, { status: 'in_review' })).statusCode, 200);
  const decided = await req(app, 'POST', `/complaints/${id}/decision`, { outcome: 'closed', explanation: 'Решено.' });
  assert.equal(decided.statusCode, 201, decided.body);
  assert.equal('escalationLevel' in decided.json(), false);
  assert.equal(escalatedEvents(decided.json()).length, 1, 'the history keeps the crossing');
  assert.deepEqual(await escalated(), []);
});

test('#364 the dashboard snapshot counts escalated requests and carries the level', async t => {
  const { app, id } = await stale(t, 200, 50);
  const all = (await req(app, 'GET', '/complaints?limit=100')).json().items;
  const trends = (await req(app, 'GET', '/analytics/trends')).json();
  valid('AnalyticsTrends', trends);
  assert.equal(trends.escalatedCount, all.filter(item => item.escalationLevel >= 2).length);
  assert.ok(trends.escalatedCount >= 1);
  assert.equal('escalatedCount' in trends.totals, false);
  assert.equal(trends.overdue.find(row => row.id === id).escalationLevel, 2);
});

test('#413 a request that is not escalated has no escalation fields', async t => {
  const { app, id } = await stale(t, 1, -100);
  const body = await card(app, id);
  assert.equal('escalationLevel' in body, false);
  assert.equal('escalationReason' in body, false);
});

test('#413 after an action the card, the count and the history agree', async t => {
  const { app, id } = await stale(t, 200, -100);
  const count = async () => (await req(app, 'GET', '/analytics/trends')).json().escalatedCount;
  const before = await card(app, id);
  assert.equal(before.escalationLevel, 2);
  const counted = await count();
  const commented = await req(app, 'POST', `/complaints/${id}/comments`, { kind: 'comment', text: 'Смотрю.' });
  assert.equal(commented.statusCode, 201, commented.body);
  const after = await card(app, id);
  assert.equal('escalationLevel' in after, false);
  assert.deepEqual(escalatedEvents(after), escalatedEvents(before));
  assert.equal(await count(), counted - 1);
});

test('#470 a neglected request that loses its assignee stays escalated', async t => {
  const { app, id } = await stale(t, 200, -100);
  const before = await card(app, id);
  assert.equal(before.escalationLevel, 2);
  const left = await req(app, 'PATCH', `/admin/users/${before.assignee.id}`, { active: false }, 'admin-1');
  assert.equal(left.statusCode, 200, left.body);
  const other = before.assignee.id === 'manager-1' ? 'manager-2' : 'manager-1';
  const after = await card(app, id, other);
  assert.equal(after.assignee, null);
  assert.equal(after.history.at(-1).kind, 'assigned');
  assert.equal(after.escalationLevel, 2);
  assert.deepEqual(escalatedEvents(after), escalatedEvents(before));
  // An assignment by a manager is an action.
  const assigned = await req(app, 'PATCH', `/complaints/${id}/assignment`, { assigneeId: other }, other);
  assert.equal(assigned.statusCode, 200, assigned.body);
  assert.equal('escalationLevel' in assigned.json(), false);
});

test('#413 undo still works on an escalated request', async t => {
  const { app, id } = await stale(t, 200, 50);
  const changed = await req(app, 'PATCH', `/complaints/${id}/status`, { status: 'in_review' });
  assert.equal(changed.statusCode, 200, changed.body);
  assert.equal(changed.json().canUndo, true);
  const undone = await req(app, 'POST', `/complaints/${id}/undo`);
  assert.equal(undone.statusCode, 200, undone.body);
  assert.equal(undone.json().status, 'new');
  assert.equal(app.store.get(id).history.filter(entry => entry.kind === 'escalated').length, 0);
});
