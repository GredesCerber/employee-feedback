// Ordinary database writes: a failed write stays pending, and a write made during another one is not lost.
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { ComplaintStore } from '../../api/dist/store.js';
import { dataset } from '../fixtures/dataset.mjs';

async function setup(t) {
  const records = new Map();
  const state = { records, fail: false, hold: false, release() { } };
  const database = {
    load: async () => [],
    async save(item) {
      if (state.hold) await new Promise(resolve => { state.release = () => { state.hold = false; resolve(); }; });
      if (state.fail) throw new Error('database temporarily unavailable');
      records.set(item.id, structuredClone(item));
    },
    close: async () => {},
  };
  const store = new ComplaintStore(undefined, database, dataset());
  store.saveInitial();
  await store.flush();
  const added = { ...store.list()[0], id: 'concurrent-write-test', number: 'A-999' };
  t.after(async () => { state.fail = false; state.release(); await store.flush(); });
  return Object.assign(state, { store, added });
}

test('#122 a successful write stores what a failed one left pending and clears the error', async t => {
  const state = await setup(t);
  state.fail = true;
  state.store.save(state.added);
  await state.store.flush();
  assert.ok(state.store.writeError);
  assert.equal(state.records.has(state.added.id), false);
  state.fail = false;
  await state.store.flush();
  assert.equal(state.store.writeError, null);
  assert.deepEqual(state.records.get(state.added.id), state.added);
});

test('#122 writes made while another one is in flight are all stored, the newest version wins', async t => {
  const state = await setup(t);
  state.hold = true;
  state.store.save(state.added);
  await setImmediate();
  const newer = { ...state.added, description: 'Newer version of the same complaint' };
  state.store.save(newer);
  state.store.save({ ...state.added, id: 'second-write-test', number: 'A-1000' });
  state.release();
  await state.store.flush();
  assert.deepEqual(state.records.get(state.added.id), newer);
  assert.ok(state.records.has('second-write-test'));
});

test('#475 a directory change made while a complaint is being written is stored too', async () => {
  let saved = null, release = () => {};
  const database = {
    load: async () => [], close: async () => {},
    save: () => new Promise(resolve => { release = resolve; }),
    saveDirectory: async snapshot => { saved = snapshot; },
  };
  const store = new ComplaintStore(undefined, database, { ...dataset(), complaints: [] });
  store.save({ ...dataset().complaints[0], id: 'slow-write-test', number: 'A-999' });
  const writing = store.flush();
  await setImmediate();
  store.updateUser('employee-1', { name: 'Новое имя' });
  release();
  await writing;
  assert.equal(saved?.users.find(user => user.id === 'employee-1').name, 'Новое имя');
});

for (const [name, code] of [['refused by the database', '22P02'], ['failed for another reason', undefined]]) {
  test(`#122 later changes are stored after one ${name}`, async () => {
    const stored = new Set();
    const failure = () => Object.assign(new Error('write failed'), code ? { code } : {});
    const store = new ComplaintStore(undefined, {
      load: async () => [], close: async () => {},
      save: async item => { if (item.id === 'refused') throw failure(); stored.add(item.id); },
      saveDirectory: async () => { throw failure(); },
    }, { ...dataset(), complaints: [] });
    store.updateUser('employee-1', { name: 'Новое имя' });
    for (const id of ['first', 'refused', 'second', 'third']) store.save({ ...dataset().complaints[0], id });
    await store.flush();
    // A refused change is skipped at once. Any other failure ends the attempt, and the next one starts with the other changes.
    if (code) assert.deepEqual([...stored], ['first', 'second', 'third']);
    await store.flush();
    assert.deepEqual([...stored].sort(), ['first', 'second', 'third']);
    assert.ok(store.writeError);
    assert.equal(store.pendingWrites, 2);
  });
}
