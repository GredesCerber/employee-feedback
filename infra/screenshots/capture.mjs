// Снимает скриншоты для README.md (английский интерфейс) и README.ru.md (русский) на синтетических данных из tests/fixtures.
// Сначала сборка и два процесса (API тестовый, с временным файлом), затем съёмка:
//   npm --prefix api run build && npm --prefix web run build
//   E2E_LANG=en E2E_RELATIVE_DATES=1 PORT=3000 WEB_ROOT="$PWD/web/dist" node tests/e2e/start-api.mjs
//   node infra/screenshots/capture.mjs --lang en --base-url http://127.0.0.1:3000
// Для русских снимков то же с E2E_LANG=ru и --lang ru.
// Нужен Playwright из tests/e2e: `npm --prefix tests/e2e ci && npm --prefix tests/e2e run e2e:install`.
// Скрипт проходит основной путь и сохраняет PNG в docs/screenshots/<lang>/.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { logins, PASSWORD } from '../../tests/e2e/accounts.mjs';

const require = createRequire(new URL('../../tests/e2e/package.json', import.meta.url));
const { chromium } = require('@playwright/test');

const arg = (name, fallback) => { const index = process.argv.indexOf(name); return (index > 0 ? process.argv[index + 1] : '') || fallback; };
const base = arg('--base-url', 'http://127.0.0.1:3000');
const lang = arg('--lang', 'ru');
if (!['ru', 'en'].includes(lang)) throw new Error(`--lang must be ru or en, got ${lang}`);
const out = name => fileURLToPath(new URL(`../../docs/screenshots/${lang}/${name}.png`, import.meta.url));
// Подписи интерфейса берём из того же каталога, что и приложение: русская строка — ключ.
const catalog = JSON.parse(readFileSync(new URL('../../web/src/i18n/translations.json', import.meta.url), 'utf8'));
const L = (key, values = {}) => {
  const template = lang === 'ru' ? key : catalog[lang][key];
  if (template === undefined) throw new Error(`No ${lang} translation for "${key}"`);
  return template.replace(/\{(\w+)\}/g, (match, name) => String(values[name] ?? match));
};

const browser = await chromium.launch();
const context = await browser.newContext({
  baseURL: base, viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2,
  locale: lang === 'en' ? 'en-US' : 'ru-RU', timezoneId: 'Asia/Omsk', colorScheme: 'light',
});
await context.addInitScript(value => localStorage.setItem('employee-feedback.locale', value), lang);
const page = await context.newPage();
const menu = () => page.getByRole('navigation', { name: L('Основное меню') });
const signIn = async login => {
  await page.getByLabel(L('Логин (код или ФИО)')).fill(login);
  await page.getByLabel(L('Пароль'), { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: L('Войти'), exact: true }).click();
  await menu().waitFor();
};
const role = async value => { await page.getByRole('button', { name: L('Выйти') }).click(); await signIn(logins[value]); };
const shot = async (name, options = {}) => {
  await page.waitForLoadState('load');
  await page.waitForTimeout(700);
  await page.mouse.move(0, 0);
  await page.screenshot({ path: out(name), ...options });
  console.log(`saved ${name}.png`);
};

const texts = {
  ru: {
    description: 'В заявках на оборудование не хватает поля «назначение изделия», из-за этого снабжение уточняет детали по телефону.',
    solution: 'Сделать поля «назначение» и «параметры» обязательными.',
    question: 'Пришлите, пожалуйста, пример заявки, где не хватило данных.',
    answer: 'Пример: заявка на насосное оборудование, не указан объект и режим работы.',
    decision: 'Добавили обязательные поля «назначение» и «параметры» в шаблон заявки.',
  },
  en: {
    description: 'Equipment purchase requests often lack the "intended use" field, so procurement has to call the requester to clarify the details.',
    solution: 'Make the "intended use" and "parameters" fields required.',
    question: 'Could you send an example of a request where the data was missing?',
    answer: 'Example: a request for pumping equipment with no site and no operating mode given.',
    decision: 'Added required "intended use" and "parameters" fields to the request template.',
  },
}[lang];

await page.goto('/');
// 0. Экран входа.
await page.getByRole('heading', { name: L('Вход в систему') }).waitFor();
await shot('00-login');
await signIn(logins.employee);
await page.getByRole('heading', { name: L('Мои обращения') }).waitFor();

// 1. Подача обращения (форма заполнена, до отправки).
await menu().getByRole('link', { name: L('Новое обращение') }).click();
await page.getByRole('radio', { name: L('Проблема') }).check();
await page.getByLabel(L('Описание'), { exact: true }).fill(texts.description);
await shot('01-submit', { fullPage: true });
await page.getByRole('button', { name: L('Далее') }).click();
await page.getByLabel(L('Категория'), { exact: true }).selectOption('cross_department');
await page.getByRole('button', { name: L('Далее') }).click();
await page.getByLabel(new RegExp(L('Предлагаемое решение'))).fill(texts.solution);
await page.getByRole('button', { name: L('Отправить обращение') }).click();
await page.getByRole('heading', { name: L('Обращение зарегистрировано') }).waitFor();
const number = (await page.locator('.registration-number').textContent()).trim();

// 2. Руководитель берёт в работу и запрашивает уточнение, автор отвечает, руководитель фиксирует итог.
const openFilters = async () => {
  const toggle = page.getByRole('button', { name: L('Фильтры'), exact: true });
  await toggle.waitFor();
  if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
};
const openInQueue = async () => {
  await menu().getByRole('link', { name: L('Очередь обращений') }).click();
  await openFilters();
  await page.getByRole('button', { name: L('Сбросить') }).click();
  await page.getByLabel(L('Поиск по номеру или тексту')).fill(number);
  await page.getByRole('button', { name: L('Применить фильтры') }).click();
  await page.locator('.complaint-list').getByRole('link', { name: number, exact: true }).click();
  await page.getByRole('heading', { name: `${L('Обращение')} ${number}` }).waitFor();
};
const openMine = async () => {
  await menu().getByRole('link', { name: L('Мои обращения') }).click();
  await page.locator('.complaint-list').getByRole('link', { name: number, exact: true }).click();
  await page.getByRole('heading', { name: `${L('Обращение')} ${number}` }).waitFor();
};
await role('manager');
await openInQueue();
await page.getByRole('button', { name: L('Начать рассмотрение') }).click();
await page.getByLabel(L('Комментарий или вопрос')).fill(texts.question);
await page.getByRole('button', { name: L('Запросить уточнение') }).click();
await page.locator('.detail-header .status-badge', { hasText: L('Ожидает уточнения') }).waitFor();
await role('employee');
await openMine();
await page.getByLabel(L('Ваш ответ на уточнение')).fill(texts.answer);
await page.getByRole('button', { name: L('Отправить ответ') }).click();
await page.locator('.detail-header .status-badge', { hasText: L('На рассмотрении') }).waitFor();
await role('manager');
await openInQueue();
await shot('04-manager-card', { fullPage: true });
await page.getByLabel(L('Итог рассмотрения')).selectOption('implemented');
await page.getByLabel(L('Обоснование решения')).fill(texts.decision);
await page.getByRole('button', { name: L('Зафиксировать итог') }).click();
await page.locator('.detail-header .status-badge', { hasText: L('Реализовано') }).waitFor();

// 3. Автор: список «Мои обращения» и карточка с историей и итогом.
await role('employee');
await menu().getByRole('link', { name: L('Мои обращения') }).click();
await page.locator('.complaint-list').getByRole('link', { name: number, exact: true }).waitFor();
await shot('02-my-complaints');
await openMine();
await shot('03-complaint-outcome', { fullPage: true });

// 4. Очередь руководителя.
await role('manager');
await menu().getByRole('link', { name: L('Очередь обращений') }).click();
await openFilters();
await page.getByRole('button', { name: L('Сбросить') }).click();
// Вкладка просроченных со свёрнутой панелью фильтров: на снимке видны уровни эскалации в строках.
await page.getByRole('button', { name: L('Просроченные'), exact: true }).click();
await page.locator('.queue-list .escalation-badge').first().waitFor();
const filtersToggle = page.getByRole('button', { name: L('Фильтры'), exact: true });
if (await filtersToggle.getAttribute('aria-expanded') === 'true') await filtersToggle.click();
await shot('05-manager-queue');

// 5. Сводка администратора и дашборд.
await role('admin');
await page.getByRole('heading', { name: L('Сводка'), exact: true }).waitFor();
await page.locator('section[aria-labelledby="summary-total"] .metric-value').waitFor();
await shot('06-admin-summary');
await menu().getByRole('link', { name: L('Дашборд') }).click();
await page.waitForTimeout(800);
await shot('07-dashboard');

await browser.close();
console.log(`complaint ${number}`);
