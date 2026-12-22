// Записывает GIF с демо-путём для README: docs/demo/demo-en.gif и demo-ru.gif.
// Запуск из корня репозитория:
//   node infra/screenshots/record-demo.mjs            — обе версии
//   node infra/screenshots/record-demo.mjs --lang en  — одна
// Скрипт сам поднимает `npm run demo` на свободных портах (en — с --seed-lang en, ru — с --seed-reset),
// проходит сценарий настоящими кликами, снимает кадры и собирает GIF в два прохода палитры.
// Нужны зависимости api/ и web/ (`npm --prefix api ci && npm --prefix web ci`), Playwright из tests/e2e
// (`npm --prefix tests/e2e ci && npm --prefix tests/e2e run e2e:install`) и ffmpeg в PATH.
// --keep-frames оставляет кадры во временной папке для проверки.
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(new URL('../../tests/e2e/package.json', import.meta.url));
const { chromium } = require('@playwright/test');

const arg = (name, fallback) => { const index = process.argv.indexOf(name); return (index > 0 ? process.argv[index + 1] : '') || fallback; };
const languages = arg('--lang', 'en,ru').split(',');
if (languages.some(lang => !['ru', 'en'].includes(lang))) throw new Error('--lang must be en, ru or en,ru');
const keepFrames = process.argv.includes('--keep-frames');
const root = fileURLToPath(new URL('../../', import.meta.url));
const catalog = JSON.parse(readFileSync(new URL('../../web/src/i18n/translations.json', import.meta.url), 'utf8'));
const size = { width: 960, height: 640 };
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

const texts = {
  ru: {
    description: 'В заявках на закупку оборудования нет поля «назначение», и снабжению приходится уточнять детали по телефону.',
    decision: 'Добавили в шаблон заявки обязательное поле «назначение изделия».',
  },
  en: {
    description: 'Equipment purchase requests have no "intended use" field, so procurement has to call to clarify the details.',
    decision: 'Added a required "intended use" field to the purchase request template.',
  },
};

/** Поднимает демо на свободных портах и возвращает адрес и функцию остановки. */
async function startDemo(lang) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/_API_KEY$/.test(key)));
  const flags = lang === 'en' ? ['--seed-lang', 'en'] : ['--seed-reset'];
  const child = spawn(process.execPath, ['infra/run-demo.mjs', '--no-install', ...flags], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
  // Останавливаем всё дерево, которое запустили сами: демо порождает API и веб-сервер.
  const stop = () => {
    if (child.exitCode !== null) return;
    if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(-child.pid, 'SIGINT');
  };
  let log = '';
  const base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`demo did not start\n${log}`)), 240_000);
    const read = chunk => {
      log += chunk;
      const found = /(http:\/\/127\.0\.0\.1:\d+)\nAPI:/.exec(log);
      if (found) { clearTimeout(timer); resolve(found[1]); }
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.once('exit', code => { clearTimeout(timer); reject(new Error(`demo exited with ${code}\n${log}`)); });
  }).catch(error => { stop(); throw error; });
  return { base, stop };
}

/** Курсор рисуется в самой странице: на снимках системного курсора нет. */
function drawCursor() {
  const add = () => {
    const cursor = document.createElement('div');
    cursor.id = 'demo-cursor';
    cursor.innerHTML = '<svg width="26" height="30" viewBox="0 0 13 15"><path d="M1 1v11l3-2.6 2 4.6 2.2-1-2-4.4h4z" fill="#111" stroke="#fff" stroke-width="1"/></svg>';
    const at = JSON.parse(sessionStorage.getItem('demo-cursor') ?? '[480,420]');
    cursor.style.cssText = `position:fixed;left:${at[0]}px;top:${at[1]}px;z-index:2147483647;pointer-events:none`;
    document.documentElement.append(cursor);
  };
  if (document.body) add(); else document.addEventListener('DOMContentLoaded', add);
}

async function record(lang) {
  const frames = mkdtempSync(join(tmpdir(), `demo-gif-${lang}-`));
  const list = [];
  const demo = await startDemo(lang);
  let browser;
  try {
    browser = await chromium.launch();
    const context = await browser.newContext({
      baseURL: demo.base, viewport: size, deviceScaleFactor: 1, reducedMotion: 'reduce',
      locale: lang === 'en' ? 'en-US' : 'ru-RU', timezoneId: 'Asia/Omsk', colorScheme: 'light',
    });
    await context.addInitScript(value => { if (!localStorage.getItem('employee-feedback.locale')) localStorage.setItem('employee-feedback.locale', value); }, lang);
    await context.addInitScript(drawCursor);
    const page = await context.newPage();
    let current = lang;
    const L = key => {
      const value = current === 'ru' ? key : catalog[current][key];
      if (value === undefined) throw new Error(`No ${current} translation for "${key}"`);
      return value;
    };
    let pointer = [480, 420];

    /** Один кадр длительностью ms. */
    const frame = async ms => {
      const name = `f${String(list.length).padStart(4, '0')}.png`;
      await page.screenshot({ path: join(frames, name), caret: 'initial' });
      list.push({ name, ms });
    };
    /** Ждёт, пока страница перестанет меняться (нет индикаторов загрузки, два снимка подряд равны). */
    const settle = async () => {
      let previous;
      for (let attempt = 0; attempt < 40; attempt++) {
        await delay(250);
        if (await page.locator('.loading-indicator, [aria-busy="true"]').count()) { previous = undefined; continue; }
        const shot = await page.screenshot({ caret: 'hide' });
        if (previous && shot.equals(previous)) return;
        previous = shot;
      }
      throw new Error(`page did not settle: ${page.url()}`);
    };
    const hold = async ms => { await settle(); await frame(ms); };
    const place = async (x, y) => {
      pointer = [x, y];
      await page.evaluate(([left, top]) => {
        sessionStorage.setItem('demo-cursor', JSON.stringify([left, top]));
        Object.assign(document.getElementById('demo-cursor').style, { left: `${left}px`, top: `${top}px` });
      }, pointer);
    };
    /** Плавная прокрутка так, чтобы элемент оказался на высоте `top` окна. */
    const scrollTo = async (locator, top = 200) => {
      await locator.waitFor();
      const from = await page.evaluate(() => window.scrollY);
      const box = await locator.boundingBox();
      const max = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
      const to = Math.max(0, Math.min(max, from + box.y - top));
      if (Math.abs(to - from) < 4) return;
      for (let step = 1; step <= 6; step++) {
        const t = step / 6;
        await page.evaluate(y => window.scrollTo({ top: y, behavior: 'instant' }), from + (to - from) * t * t * (3 - 2 * t));
        await frame(60);
      }
    };
    const moveTo = async locator => {
      await locator.waitFor();
      let box = await locator.boundingBox();
      if (box.y < 0 || box.y + box.height > size.height - 20) { await scrollTo(locator, 260); box = await locator.boundingBox(); }
      const [x0, y0] = pointer;
      const x1 = box.x + Math.min(box.width / 2, 90), y1 = box.y + box.height / 2;
      for (let step = 1; step <= 5; step++) {
        const t = step / 5, ease = t * t * (3 - 2 * t);
        await place(x0 + (x1 - x0) * ease, y0 + (y1 - y0) * ease);
        await frame(50);
      }
    };
    const click = async (locator, action) => {
      await moveTo(locator);
      await frame(160);
      await (action ? action() : locator.click());
      await page.mouse.move(0, 0);
    };
    /** Набор текста порциями, чтобы ввод был виден. */
    const type = async (locator, text) => {
      await click(locator);
      const words = text.split(' ');
      for (let end = 4; end < words.length + 4; end += 4) {
        await locator.fill(words.slice(0, end).join(' '));
        await frame(120);
      }
    };
    const menu = () => page.getByRole('navigation', { name: L('Основное меню') });
    const nav = name => click(menu().getByRole('link', { name: L(name) }));
    const role = value => {
      const select = page.getByLabel(L('Демонстрационная роль'));
      return click(select, () => select.selectOption(value));
    };
    const heading = name => page.getByRole('heading', { name }).waitFor();
    const top = () => page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));

    // 1. Сотрудник подаёт обращение и получает номер.
    await page.goto('/');
    await heading(L('Вход в систему'));
    await hold(900);
    await click(page.getByRole('button', { name: new RegExp(L('Сотрудник закупок')) }));
    await heading(L('Мои обращения'));
    await hold(400);
    await nav('Новое обращение');
    await page.getByLabel(L('Тип обращения')).selectOption('problem');
    const card = page.locator('.category-card[data-category="cross_department"]');
    await card.waitFor();
    await hold(500);
    await click(card);
    await hold(600);
    const description = page.getByLabel(L('Описание'));
    await scrollTo(description, 120);
    await type(description, texts[lang].description);
    await hold(600);
    await click(page.getByRole('button', { name: L('Отправить обращение') }));
    await heading(L('Обращение зарегистрировано'));
    const number = (await page.locator('.registration-number').textContent()).trim();
    await scrollTo(page.locator('.registration-number'), 280);
    await hold(1500);

    // 2. Руководитель видит очередь с эскалацией, берёт обращение и фиксирует решение.
    await role('manager');
    await heading(L('Очередь обращений'));
    // Переход по меню убирает подсказку «страница для сотрудников», оставшуюся после смены роли.
    await nav('Очередь обращений');
    await top();
    await hold(700);
    // Просроченные обращения: в строках очереди видны уровни эскалации.
    const quick = name => page.getByRole('group', { name: L('Быстрые фильтры') }).getByRole('button', { name: L(name), exact: true });
    await click(quick('Просроченные'));
    await page.locator('.queue-list .escalation-badge').first().waitFor();
    await settle();
    await scrollTo(page.locator('.queue-list-header'), 120);
    await hold(2100);
    await click(quick('Все'));
    await settle();
    const link = page.locator('.complaint-list').getByRole('link', { name: number, exact: true });
    await click(link);
    await heading(`${L('Обращение')} ${number}`);
    await top();
    await hold(500);
    const start = page.getByRole('button', { name: L('Начать рассмотрение') });
    await scrollTo(start, 320);
    await click(start);
    await page.locator('.detail-header .status-badge', { hasText: L('На рассмотрении') }).waitFor();
    await hold(600);
    const outcome = page.getByLabel(L('Итог рассмотрения'));
    await scrollTo(outcome, 180);
    await click(outcome, () => outcome.selectOption('implemented'));
    await type(page.getByLabel(L('Обоснование решения')), texts[lang].decision);
    await click(page.getByRole('button', { name: L('Зафиксировать итог') }));
    await page.locator('.detail-header .status-badge', { hasText: L('Реализовано') }).waitFor();
    await top();
    await hold(900);

    // 3. Сотрудник видит итог и историю.
    // Со страницы карточки смена роли ведёт сразу в ту же карточку у сотрудника.
    await role('employee');
    await heading(`${L('Обращение')} ${number}`);
    await top();
    await settle();
    await scrollTo(page.getByRole('heading', { name: L('Итог рассмотрения') }).first(), 90);
    await hold(1800);
    await scrollTo(page.locator('.complaint-history'), 130);
    await hold(1300);
    await top();

    // 4. Дашборд руководителя.
    await role('manager');
    await heading(`${L('Обращение')} ${number}`);
    await nav('Дашборд');
    await heading(L('Дашборд'));
    await top();
    await hold(900);
    await scrollTo(page.locator('.escalation-summary'), 260);
    await hold(1900);
    await top();

    // 5. Переключение языка интерфейса.
    const other = lang === 'en' ? 'ru' : 'en';
    await click(page.getByRole('button', { name: new RegExp(`^${other.toUpperCase()} ·`) }));
    current = other;
    await heading(L('Дашборд'));
    await hold(1400);

    await browser.close();
  } finally {
    await browser?.close();
    demo.stop();
  }
  encode(lang, frames, list);
  if (keepFrames) console.log(`frames: ${frames}`); else rmSync(frames, { recursive: true, force: true });
}

function encode(lang, frames, list) {
  const manifest = join(frames, 'frames.txt');
  // Последний файл повторён: так concat учитывает его длительность.
  writeFileSync(manifest, `${list.map(item => `file '${item.name}'\nduration ${item.ms / 1000}`).join('\n')}\nfile '${list.at(-1).name}'\n`);
  const out = join(root, 'docs', 'demo', `demo-${lang}.gif`);
  mkdirSync(join(root, 'docs', 'demo'), { recursive: true });
  const palette = join(frames, 'palette.png');
  const input = ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', manifest];
  execFileSync('ffmpeg', [...input, '-vf', 'palettegen=stats_mode=full', '-frames:v', '1', '-update', '1', palette], { stdio: 'inherit' });
  execFileSync('ffmpeg', [...input, '-i', palette, '-lavfi', 'paletteuse=dither=none:diff_mode=rectangle', '-fps_mode', 'vfr', '-loop', '0', out], { stdio: 'inherit' });
  const seconds = list.reduce((sum, item) => sum + item.ms, 0) / 1000;
  console.log(`saved ${out}: ${list.length} frames, ${seconds.toFixed(1)} s, ${(statSync(out).size / 1e6).toFixed(2)} MB`);
}

for (const lang of languages) await record(lang);
