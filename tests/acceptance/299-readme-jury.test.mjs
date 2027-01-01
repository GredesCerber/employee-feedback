// #299: README проекта — описание, экраны, запуск, первые шаги, честные ограничения, проверка ссылок.
// Русская версия — README.ru.md (проверяется по разделам), английская — README.md (ссылки, переключатель языка).
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = fileURLToPath(new URL('../../', import.meta.url));
const readme = readFileSync(join(root, 'README.ru.md'), 'utf8');
const readmeEn = readFileSync(join(root, 'README.md'), 'utf8');
const sections = readme.split(/^## /m);
const section = title => {
  const found = sections.find(part => part.startsWith(title));
  assert.ok(found, `в README есть раздел «${title}»`);
  return found;
};

test('#299 начало README: проблема, ценность, три роли, путь, оглавление; без инструкций агентам', () => {
  const intro = readme.slice(0, readme.indexOf('\n## ', readme.indexOf('## Содержание') + 1));
  assert.match(intro, /проблем/i, 'в начале описана проблема');
  for (const role of ['Сотрудник', 'Руководитель', 'Администратор']) assert.ok(intro.includes(role), `в начале есть роль ${role}`);
  assert.match(intro, /## Содержание/, 'есть оглавление');
  const toc = section('Содержание');
  for (const anchor of toc.matchAll(/\]\(#([^)]+)\)/g)) {
    const heading = readme.split('\n').filter(line => /^#{2,3} /.test(line))
      .map(line => line.replace(/^#+ /, '').toLowerCase().replace(/[^\p{L}\p{N} -]/gu, '').replace(/ /g, '-'));
    assert.ok(heading.includes(anchor[1]), `якорь оглавления #${anchor[1]} ведёт на заголовок`);
  }
  assert.doesNotMatch(readme, /hk task|hk commit|HK_AGENT|next_actions/, 'нет внутренних инструкций агентам');
});

test('#299 экраны: минимум пять реальных скриншотов из docs/screenshots с подписями и alt', () => {
  const screens = section('Экраны');
  const images = [...screens.matchAll(/!\[([^\]]*)\]\(([^)]+)\)/g)];
  assert.ok(images.length >= 5, `скриншотов: ${images.length}`);
  for (const [, alt, path] of images) {
    assert.ok(alt.trim().length >= 10, `alt-текст у ${path}`);
    assert.match(path, /^docs\/screenshots\/(?:(?:en|ru)\/)?[\w-]+\.png$/, `относительный путь ${path}`);
    const file = join(root, path);
    assert.ok(existsSync(file) && statSync(file).size > 10_000, `файл ${path} существует`);
    assert.equal(readFileSync(file).subarray(1, 4).toString('latin1'), 'PNG', `${path} — PNG`);
  }
  const text = screens.toLowerCase();
  for (const word of ['подача', 'мои обращения', 'истори', 'очередь', 'сводка']) assert.ok(text.includes(word), `подпись про «${word}»`);
});

test('#299 запуск: команда, health, остановка, тесты, роли, порты, хранение данных', () => {
  const run = section('Запуск');
  for (const needle of ['npm start', 'ADMIN_PASSWORD', '/api/health', 'Ctrl+C', 'docker compose up --build', 'docker compose down', 'Node.js']) {
    assert.ok(run.includes(needle), `в разделе запуска есть ${needle}`);
  }
  assert.match(run, /порт/i);
  assert.match(run, /PERSIST_FILE/);
  assert.match(run, /DATABASE_URL/);
  const tests = section('Тесты');
  for (const needle of ['npm --prefix api test', 'npm --prefix web test', 'node --test', 'test:e2e']) assert.ok(tests.includes(needle), `тесты: ${needle}`);
  assert.ok(section('Первые шаги').includes('admin-1'), 'первый вход');
});

test('#299 ограничения: чего в программе нет, сказано прямо, планы отделены', () => {
  const limits = section('Ограничения и планы');
  for (const topic of ['вложений', 'Битрикс24', '1С', 'В планах']) assert.ok(limits.includes(topic), topic);
});

// Убран серверный режим демо: общий вход без пароля и заливка данных. Демо в браузере (web/demo) — отдельная сборка без сервера,
// о ней говорят только README и архитектура.
test('README и инструкции не описывают убранный режим демо', () => {
  const aboutBrowserDemo = ['README.md', 'README.ru.md', 'docs/architecture.md'];
  const files = ['README.md', 'README.ru.md', 'infra/README.md', 'infra/ENV.md', 'docs/access.md', 'docs/architecture.md', 'api/README.md', 'web/README.md'];
  for (const file of files) {
    const text = readFileSync(join(root, file), 'utf8');
    assert.doesNotMatch(text, /DEMO_|SEED_|npm run demo|demo1234|X-Demo-User|(?<!web|e2e)\/demo\/|onrender|render\.yaml|режим демо|демо-режим/i, file);
    if (!aboutBrowserDemo.includes(file)) assert.doesNotMatch(text, /демо/i, file);
  }
});

test('#299 ссылки и безопасность: нет битых локальных ссылок, localhost как публичной ссылки, токенов', () => {
  for (const [, target] of readme.matchAll(/\]\(([^)]+)\)/g)) {
    if (/^(https?:|mailto:|#)/.test(target)) continue;
    const path = normalize(join(root, target.split('#')[0]));
    assert.ok(existsSync(path), `локальная ссылка ${target} существует`);
  }
  assert.doesNotMatch(readme, /\]\(https?:\/\/(localhost|127\.0\.0\.1)/, 'localhost не подаётся как публичная ссылка');
  const intro = readme.slice(0, readme.indexOf('## Содержание'));
  assert.match(intro, /npm start/, 'локальный запуск в первом блоке');
  assert.match(intro, /docker compose up --build/, 'запуск через Docker в первом блоке');
  assert.doesNotMatch(readme, /sk-ant-|ghp_|github_pat_|@[\w.-]+\.(ru|com)\b/, 'нет токенов и почты');
});

test('#299 английский README: переключатель языка, запуск, первый вход, живые локальные ссылки и картинки', () => {
  assert.match(readmeEn, /\]\(README\.ru\.md\)|href="README\.ru\.md"/, 'ссылка на русскую версию');
  assert.match(readme, /href="README\.md"/, 'ссылка на английскую версию');
  for (const needle of ['npm start', 'docker compose up --build', '/api/health', 'ADMIN_PASSWORD', 'admin-1']) {
    assert.ok(readmeEn.includes(needle), `README.md: ${needle}`);
  }
  for (const [, target] of readmeEn.matchAll(/\]\(([^)]+)\)/g)) {
    if (/^(https?:|mailto:|#)/.test(target)) continue;
    assert.ok(existsSync(normalize(join(root, target.split('#')[0]))), `README.md: локальная ссылка ${target} существует`);
  }
});
