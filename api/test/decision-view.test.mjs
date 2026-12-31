// Блок решения показывается по тому же правилу, что автор, комментарии и история карточки.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { fullFormats } from 'ajv-formats/dist/formats.js';
import { buildApp, bearer } from '../../tests/fixtures/api.mjs';

const ajv = new Ajv2020({ strict: false, formats: fullFormats });
ajv.addSchema(JSON.parse(readFileSync(new URL('../../contracts/api.yaml', import.meta.url), 'utf8')), 'contract');
const validComplaint = ajv.compile({ $ref: 'contract#/components/schemas/Complaint' });

/** Завершённое обращение с комментарием, историей и решением. */
function storeDecided(app, anonymous) {
  const item = app.store.get('complaint-1'), { author, createdAt } = item;
  Object.assign(item, { anonymous, status: 'closed', closedAt: createdAt,
    comments: [{ id: 'complaint-1-comment-000001', author, kind: 'comment', text: 'Комментарий.', createdAt }],
    history: [{ id: 'complaint-1-event-000001', kind: 'decided', actor: author, createdAt, fromStatus: 'in_review', toStatus: 'closed', text: 'Итог.' }],
    decision: { outcome: 'closed', explanation: 'Итог.', actions: null, author, createdAt } });
  app.store.save(item);
  return author;
}
const people = view => [view.comments[0].author, view.history[0].actor, view.decision.author];

for (const anonymous of [true, false]) {
  test(`блок решения следует общему правилу показа карточки (anonymous: ${anonymous})`, async t => {
    const app = buildApp();
    t.after(() => app.close());
    const author = storeDecided(app, anonymous);
    const read = async (url, user) => {
      const response = await app.inject({ url, headers: { authorization: bearer(user) } });
      assert.equal(response.statusCode, 200, response.body);
      return response.json();
    };
    const label = anonymous ? { name: 'Автор (аноним)' } : author;
    for (const user of ['manager-1', 'admin-1']) {
      const card = await read('/complaints/complaint-1', user);
      const row = (await read('/complaints?limit=100', user)).items.find(entry => entry.id === 'complaint-1');
      for (const view of [card, row]) {
        assert.deepEqual(people(view), [label, label, label], user);
        assert.ok(validComplaint(view), JSON.stringify(validComplaint.errors));
      }
      assert.equal(card.decision.explanation, 'Итог.');
    }
    const own = await read('/complaints/complaint-1', author.id);
    assert.deepEqual(people(own), [author, author, author]);
    assert.ok(validComplaint(own), JSON.stringify(validComplaint.errors));
    assert.deepEqual(app.store.get('complaint-1').decision.author, author, 'запись в хранилище');
  });
}

test('решение другого участника подписано его именем', async t => {
  const app = buildApp();
  t.after(() => app.close());
  storeDecided(app, true);
  const item = app.store.get('complaint-1'), manager = app.store.users.find(user => user.id === 'manager-1');
  item.decision.author = manager;
  app.store.save(item);
  const response = await app.inject({ url: '/complaints/complaint-1', headers: { authorization: bearer('admin-1') } });
  assert.deepEqual(response.json().decision.author, manager);
});
