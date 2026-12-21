// #451: SEED_LANG=en loads the English demo data with the same ids, numbers and routing as the Russian seed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const cyrillic = /[А-Яа-яЁё]/;
// The seed language is fixed when the module loads, so each language is read in its own process.
function load(lang) {
  const script = `
    const { seedComplaints, seedUsers, seedReferenceData, seedLanguage } = await import('./dist/seed.js');
    console.log(JSON.stringify({ seedLanguage, users: seedUsers, reference: seedReferenceData, complaints: seedComplaints() }));`;
  const env = { ...process.env };
  delete env.SEED_LANG;
  if (lang) env.SEED_LANG = lang;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: new URL('..', import.meta.url), env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test('#451 without SEED_LANG the seed stays Russian', () => {
  const ru = load(undefined);
  assert.equal(ru.seedLanguage, 'ru');
  assert.equal(ru.users.find(user => user.id === 'employee-1').name, 'Сотрудник закупок');
  assert.ok(cyrillic.test(ru.complaints[0].description));
});

test('#451 SEED_LANG=en gives English texts with the same ids, numbers and routing', () => {
  const ru = load(undefined);
  const en = load('en');
  assert.equal(en.seedLanguage, 'en');
  assert.deepEqual(en.users.map(user => [user.id, user.role, user.departmentId]), ru.users.map(user => [user.id, user.role, user.departmentId]));
  assert.deepEqual(en.complaints.map(item => [item.id, item.number, item.categoryId, item.status, item.author.id, item.assignee.id]),
    ru.complaints.map(item => [item.id, item.number, item.categoryId, item.status, item.author.id, item.assignee.id]));
  assert.deepEqual(en.reference.categories.map(item => [item.id, item.assigneeId]), ru.reference.categories.map(item => [item.id, item.assigneeId]));
  const texts = [
    ...en.users.map(user => user.name),
    ...en.reference.departments.map(item => item.name),
    ...en.reference.categories.map(item => item.name),
    ...en.complaints.flatMap(item => [item.description, item.nextAction, item.decision?.explanation ?? '', ...item.comments.map(comment => comment.text), item.feedback?.comment ?? '']),
  ];
  assert.deepEqual(texts.filter(text => cyrillic.test(text)), []);
  assert.equal(en.users.find(user => user.id === 'employee-1').name, 'Procurement employee');
});
