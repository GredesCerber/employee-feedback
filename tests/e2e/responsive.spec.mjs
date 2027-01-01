// Адаптивная вёрстка (#112, R10): экраны на 360, 768 и 1280 px без горизонтального скролла.
// Роль хранится в памяти SPA, поэтому после первого открытия ходим по ссылкам и переключателю роли.
import { test, expect } from '@playwright/test';
import { authHeaders, startAs, switchRole, formStep } from './session.mjs';

// Каждый переход начинается сотрудником; экран входа проверяет login.spec.mjs.
test.beforeEach(({ page }) => startAs(page, 'employee'));

const widths = [360, 768, 1280];
const narrow = 360;

function menuLink(page, name) {
  return page.getByRole('navigation', { name: 'Основное меню' }).getByRole('link', { name });
}

async function expectNoHorizontalScroll(page, screen) {
  const size = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }));
  expect(size.scroll, `${screen}: scrollWidth ${size.scroll} > innerWidth ${size.inner}`).toBeLessThanOrEqual(size.inner);
}

/** Кнопки и поля на узком экране: область нажатия не меньше 40 px по высоте. */
async function expectTapTargets(page, screen) {
  const small = await page.evaluate(() => {
    const controls = [...document.querySelectorAll('button, select, textarea, input, .primary-link, nav a')];
    return controls.flatMap(element => {
      const target = element instanceof HTMLInputElement && (element.type === 'checkbox' || element.type === 'radio')
        ? element.closest('label') ?? element
        : element;
      const box = target.getBoundingClientRect();
      if (box.width === 0 && box.height === 0) return [];
      return box.height < 40 ? [`${element.tagName.toLowerCase()} «${(target.textContent || element.getAttribute('aria-label') || '').trim().slice(0, 30)}» ${box.height}px`] : [];
    });
  });
  expect(small, `${screen}: мелкие элементы`).toEqual([]);
}

async function checkScreen(page, width, screen, heading) {
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  await expectNoHorizontalScroll(page, `${width}px ${screen}`);
  if (width === narrow) await expectTapTargets(page, `${width}px ${screen}`);
}

for (const width of widths) {
  test(`экраны без горизонтального скролла на ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    await switchRole(page, 'employee');

    await menuLink(page, 'Новое обращение').click();
    await checkScreen(page, width, 'подача', 'Новое обращение');

    await menuLink(page, 'Мои обращения').click();
    await checkScreen(page, width, 'мои обращения', 'Мои обращения');
    await page.locator('.complaint-list .complaint-number').first().click();
    await checkScreen(page, width, 'карточка автора', /^Обращение /);

    // После #203 смена роли на карточке ведёт на парную карточку /queue/:id, поэтому в очередь идём через меню.
    await switchRole(page, 'manager');
    await menuLink(page, 'Очередь обращений').click();
    await checkScreen(page, width, 'очередь', 'Очередь обращений');
    const toggle = page.getByRole('button', { name: 'Фильтры', exact: true });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('form.filter-form')).toBeHidden();
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('form.filter-form')).toBeVisible();
    await expectNoHorizontalScroll(page, `${width}px очередь с фильтрами`);
    if (width === narrow) await expectTapTargets(page, `${width}px очередь с фильтрами`);
    await page.locator('.complaint-list .complaint-number').first().click();
    await checkScreen(page, width, 'карточка руководителя', /^Обращение /);

    await switchRole(page, 'admin');
    await checkScreen(page, width, 'сводка', 'Сводка');
  });
}

test('на узком экране шапка: навигация и выбор языка не перекрываются', async ({ page }) => {
  await page.setViewportSize({ width: narrow, height: 800 });
  await page.goto('/');
  const select = page.getByRole('group', { name: 'Language / Язык / Тіл' });
  const links = page.getByRole('navigation', { name: 'Основное меню' }).getByRole('link');
  await expect(select).toBeVisible();
  await expect(links).toHaveCount(2);
  const boxes = [await select.boundingBox()];
  for (const link of await links.all()) {
    await expect(link).toBeVisible();
    boxes.push(await link.boundingBox());
  }
  for (const box of boxes) {
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(narrow);
  }
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const [a, b] = [boxes[i], boxes[j]];
      const overlap = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
      expect(overlap, `элементы шапки ${i} и ${j} перекрываются`).toBe(false);
    }
  }
  await menuLink(page, 'Новое обращение').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Новое обращение' })).toBeVisible();
});

// #352: телефоны 320, 360 и 414 px — без горизонтального скролла, цели нажатия не меньше 44 px, длинное переносится.
const phoneWidths = [320, 360, 414];
const longWord = 'Оченьдлинноесловобезпробелов'.repeat(4) + ' №1234567890123456789012345678901234567890';

/** Скрытое визуально (1×1 px для скринридера) вместе с содержимым: не видно и не нажимается. */
const HIDDEN_HELPER = `window.__srOnly = element => { for (let node = element; node; node = node.parentElement) { const box = node.getBoundingClientRect(); if (box.width <= 1 && box.height <= 1 && getComputedStyle(node).position === 'absolute') return true; } return false; };`;

/** Цели нажатия меньше 44×44 px. Ссылки внутри строки текста не считаются (WCAG 2.5.8, inline). */
async function smallTargets(page) {
  return page.evaluate(() => {
    const inline = link => getComputedStyle(link).display === 'inline'
      && [...link.parentElement.childNodes].some(node => node !== link && node.nodeType === Node.TEXT_NODE && node.textContent.trim().length > 1);
    return [...document.querySelectorAll('button, select, textarea, input, summary, a[href]')].flatMap(element => {
      if (window.__srOnly(element) || element.closest('.visually-hidden, .skip-link, .leaflet-control-attribution, .leaflet-marker-pane') || element.matches('.skip-link')) return [];
      if (element instanceof HTMLAnchorElement && inline(element)) return [];
      const toggle = element instanceof HTMLInputElement && (element.type === 'checkbox' || element.type === 'radio');
      const target = toggle ? element.closest('label') ?? element : element;
      if (!target.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true })) return [];
      const box = target.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) return [];
      if (box.height >= 43.5 && box.width >= 43.5) return [];
      const name = (target.textContent || element.getAttribute('aria-label') || element.getAttribute('type') || '').trim().slice(0, 30);
      return [`${element.tagName.toLowerCase()}.${element.className} «${name}» ${Math.round(box.width)}×${Math.round(box.height)}`];
    });
  });
}

/** Элементы, выходящие за правый край экрана или обрезающие свой текст. */
async function clipped(page) {
  return page.evaluate(() => {
    const scrolls = element => { for (let node = element.parentElement; node && node !== document.body; node = node.parentElement) { if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(node).overflowX)) return true; } return false; };
    return [...document.querySelectorAll('body *')].flatMap(element => {
      if (window.__srOnly(element) || element.closest('.visually-hidden, .leaflet-container, svg') || !element.checkVisibility({ checkVisibilityCSS: true })) return [];
      const box = element.getBoundingClientRect();
      if (box.width === 0) return [];
      const style = getComputedStyle(element);
      const cut = /(hidden|clip)/.test(style.overflowX) && element.scrollWidth > element.clientWidth + 1 && element.textContent.trim() && !element.matches('input, select, textarea');
      const outside = box.right > window.innerWidth + 1 && box.left < window.innerWidth && !scrolls(element);
      return cut || outside ? [`${element.tagName.toLowerCase()}.${element.className} «${element.textContent.trim().slice(0, 30)}» right=${Math.round(box.right)}${cut ? ' clipped' : ''}`] : [];
    }).slice(0, 15);
  });
}

async function checkPhone(page, label) {
  // networkidle на dev-сервере не наступает: ждём, пока пройдёт задержка индикатора (300 мс) и загрузка.
  await page.waitForTimeout(600);
  await expect(page.locator('.loading-indicator')).toHaveCount(0);
  await page.evaluate(HIDDEN_HELPER);
  await expectNoHorizontalScroll(page, label);
  expect.soft(await clipped(page), `${label}: выходит за край или обрезано`).toEqual([]);
  expect.soft(await smallTargets(page), `${label}: цели нажатия меньше 44 px`).toEqual([]);
}

/** Пары элементов шапки, чьи прямоугольники пересекаются. */
async function overlapping(page) {
  return page.evaluate(() => {
    const parts = [...document.querySelectorAll('.app-header .brand, .app-header .language-switch, .notification-bell > button')]
      .map(element => [element.getAttribute('class') || element.tagName, element.getBoundingClientRect()]).filter(([, box]) => box.width > 0);
    return parts.flatMap(([a, x], index) => parts.slice(index + 1).filter(([, y]) => x.left < y.right - 1 && y.left < x.right - 1 && x.top < y.bottom - 1 && y.top < x.bottom - 1).map(([b]) => `${a} × ${b}`));
  });
}

async function openDisclosures(page) {
  await page.locator('main details:not([open]) > summary').evaluateAll(nodes => nodes.forEach(node => node.click()));
}

for (const width of phoneWidths) {
  test(`#352 вход на ${width} px`, async ({ page }) => {
    await page.addInitScript(() => localStorage.removeItem('auth-session'));
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await checkPhone(page, `${width}px вход`);
  });

  test(`#352 подача, мои обращения, карточки, очередь, дашборд и сводка на ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    // Элементы шапки не налезают друг на друга ни в одной роли.
    for (const role of ['manager', 'employee']) {
      await switchRole(page, role);
      await expect(page.getByRole('button', { name: /уведомлени/i })).toBeVisible();
      expect(await overlapping(page), `${width}px шапка, ${role}`).toEqual([]);
      if (process.env.E2E_SHOT_DIR) await page.screenshot({ path: `${process.env.E2E_SHOT_DIR}/header-${role}-${width}.png` });
    }

    await menuLink(page, 'Новое обращение').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Новое обращение' })).toBeVisible();
    await page.getByLabel('Описание', { exact: true }).fill(longWord);
    await checkPhone(page, `${width}px подача, описание`);
    await formStep(page, 2);
    await page.getByRole('button', { name: /Показать все категории/ }).click();
    await page.getByLabel('Категория', { exact: true }).selectOption({ index: 1 });
    await checkPhone(page, `${width}px подача, категория`);
    await formStep(page, 3);
    await openDisclosures(page);
    await checkPhone(page, `${width}px подача, отправка`);
    await page.getByRole('button', { name: 'Отправить обращение' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Обращение зарегистрировано' })).toBeVisible();
    await checkPhone(page, `${width}px подтверждение`);

    await page.getByRole('link', { name: 'К моим обращениям' }).click();
    await expect(page.locator('.complaint-list .complaint-number').first()).toBeVisible();
    await checkPhone(page, `${width}px мои обращения`);
    await page.locator('.complaint-item', { hasText: longWord.slice(0, 30) }).first().locator('.complaint-number').click();
    await expect(page.getByRole('heading', { level: 1, name: /^Обращение / })).toBeVisible();
    await openDisclosures(page);
    await checkPhone(page, `${width}px карточка автора`);
    // Второе такое же обращение: в очереди появляется подсказка объединения (#363), а после — общая проблема на дашборде.
    const firstId = new URL(page.url()).pathname.split('/').pop();
    const twin = await page.request.post('/api/complaints', { headers: await authHeaders(page, 'employee-1'), data: { type: 'problem', categoryId: 'documents', description: longWord } });
    expect(twin.status()).toBe(201);

    await switchRole(page, 'manager');
    await menuLink(page, 'Очередь обращений').click();
    await expect(page.locator('.complaint-list .complaint-number').first()).toBeVisible();
    const hint = page.getByRole('region', { name: 'Похожие обращения в очереди' });
    await expect(hint).toBeVisible();
    await hint.locator('summary').click();
    await expect(hint.getByRole('checkbox').first()).toBeVisible();
    await checkPhone(page, `${width}px очередь`);
    await page.getByRole('button', { name: 'Фильтры', exact: true }).click();
    await checkPhone(page, `${width}px очередь с фильтрами`);
    await page.locator('.complaint-item', { hasText: longWord.slice(0, 30) }).first().locator('.complaint-number').click();
    await expect(page.getByRole('heading', { level: 1, name: /^Обращение / })).toBeVisible();
    await openDisclosures(page);
    await checkPhone(page, `${width}px карточка руководителя`);

    const merged = await page.request.post('/api/problems', { headers: await authHeaders(page, 'manager-1'), data: { title: longWord.slice(0, 120), complaintIds: [firstId, (await twin.json()).id] } });
    expect(merged.status()).toBe(201);
    await menuLink(page, 'Дашборд').click();
    await expect(page.getByRole('table', { name: 'Эффект пилота' })).toBeVisible();
    await checkPhone(page, `${width}px дашборд`);
    // То же длинное название на широких экранах.
    for (const wide of [768, 1280]) {
      await page.setViewportSize({ width: wide, height: 800 });
      await expectNoHorizontalScroll(page, `${wide}px дашборд с длинным названием проблемы`);
    }
    await page.setViewportSize({ width, height: 800 });
    // Кликабельные плитки выглядят так же, как остальные: столбиком, по левому краю.
    for (const tile of await page.locator('.metric-card-link').all()) await expect(tile).toHaveCSS('display', 'flex');
    if (process.env.E2E_SHOT_DIR) await page.screenshot({ path: `${process.env.E2E_SHOT_DIR}/dashboard-${width}.png` });

    await switchRole(page, 'admin');
    await menuLink(page, 'Сводка').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Сводка' })).toBeVisible();
    await openDisclosures(page);
    await checkPhone(page, `${width}px сводка`);

    await menuLink(page, 'Пользователи и права').click();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await openDisclosures(page);
    await checkPhone(page, `${width}px пользователи и права`);
    await switchRole(page, 'employee');
    await menuLink(page, 'Мои обращения').click();
    await page.getByRole('link', { name: 'Вся лента улучшений' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Вы предложили — мы сделали' })).toBeVisible();
    await checkPhone(page, `${width}px лента улучшений`);
  });
}

test('на телефоне в «Пользователи и права» роль, статус и ответственный читаются целиком', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/');
  await switchRole(page, 'admin');
  await menuLink(page, 'Пользователи и права').click();
  const row = page.getByRole('table', { name: 'Пользователи' }).locator('tbody tr').first();
  await expect(row.getByText('Активен', { exact: true })).toBeVisible();
  const status = await row.getByText('Активен', { exact: true }).evaluate(cell => cell.getBoundingClientRect().height / parseFloat(getComputedStyle(cell).lineHeight));
  expect(status, 'статус в одну строку').toBeLessThan(1.5);
  expect((await row.getByRole('combobox').boundingBox()).width, 'поле роли').toBeGreaterThan(160);
  await row.getByRole('button', { name: 'Сменить пароль' }).click();
  for (const width of [320, 1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    const password = await row.getByLabel(/^Новый пароль/).boundingBox();
    const save = await row.getByRole('button', { name: 'Сохранить' }).boundingBox();
    const cancel = await row.getByRole('button', { name: 'Отмена' }).boundingBox();
    expect(password.width, `${width}px: поле пароля`).toBeGreaterThan(190);
    expect(save.y - password.y - password.height, `${width}px: зазор между полем и кнопкой`).toBeGreaterThanOrEqual(7.5);
    expect(Math.abs(cancel.y - save.y), `${width}px: кнопки в одном ряду`).toBeLessThan(1);
  }
  await row.getByRole('button', { name: 'Отмена' }).click();
  const routing = page.getByRole('table', { name: 'Редактирование маршрутов категорий' }).locator('tbody tr').first();
  expect((await routing.getByRole('combobox').boundingBox()).width, 'поле ответственного').toBeGreaterThan(200);
});

test('на телефоне обработка обращения стоит выше объединения, а поля не вызывают увеличение страницы', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/');
  // Своё обращение: чужое новое могло уже войти в общую проблему, и объединять его не предлагают.
  const text = 'Порядок блоков в карточке руководителя на телефоне';
  const sent = await page.request.post('/api/complaints', { headers: await authHeaders(page, 'employee-1'), data: { type: 'problem', categoryId: 'documents', description: text } });
  expect(sent.status()).toBe(201);
  await switchRole(page, 'manager');
  await menuLink(page, 'Очередь обращений').click();
  await page.locator('.complaint-item', { hasText: text }).first().locator('.complaint-number').click();
  const panel = page.getByRole('heading', { name: 'Обработка обращения' });
  await expect(panel).toBeVisible();
  const merge = page.locator('summary', { hasText: 'Объединить с похожими' });
  expect((await panel.boundingBox()).y).toBeLessThan((await merge.boundingBox()).y);
  // Safari на iPhone приближает страницу, если шрифт поля мельче 16 px.
  const small = () => page.locator('select, textarea, input:not([type=checkbox]):not([type=radio])')
    .evaluateAll(fields => fields.filter(field => parseFloat(getComputedStyle(field).fontSize) < 16).map(field => field.id || field.getAttribute('aria-label')));
  expect(await small()).toEqual([]);
  await menuLink(page, 'Дашборд').click();
  await expect(page.getByRole('table', { name: 'Эффект пилота' })).toBeVisible();
  expect(await small()).toEqual([]);
});
