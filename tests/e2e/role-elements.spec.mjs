import { test, expect } from '@playwright/test';
import { startAs, switchRole } from './session.mjs';

// Каждый переход начинается сотрудником; экран входа проверяет login.spec.mjs.
test.beforeEach(({ page }) => startAs(page, 'employee'));

const matrix = [
  { role: 'employee', links: [ ['Мои обращения', '/my'], ['Новое обращение', '/submit'] ] },
  { role: 'manager', links: [ ['Очередь обращений', '/queue'], ['Дашборд', '/dashboard'] ] },
  // «Пользователи и права» добавлены в меню администратора в #375.
  { role: 'admin', links: [ ['Сводка', '/summary'], ['Дашборд', '/dashboard'], ['Пользователи и права', '/admin'] ] },
];

async function openAs(page, role) {
  await page.goto('/');
  if (role !== 'employee') await switchRole(page, role);
}

for (const { role, links } of matrix) {
  test(`${role}: каждый пункт меню ведёт на свою страницу без редиректа`, async ({ page }) => {
    await openAs(page, role);
    const navigation = page.getByRole('navigation', { name: 'Основное меню' });
    await expect(navigation.getByRole('link'), `${role}: набор пунктов меню`).toHaveCount(links.length);
    for (const [label, path] of links) {
      await test.step(`${role}: ${label} → ${path}`, async () => {
        const link = navigation.getByRole('link', { name: label, exact: true });
        await expect(link, `${role}: ссылка «${label}» доступна`).toBeVisible();
        await expect(link, `${role}: адрес «${label}»`).toHaveAttribute('href', path);
        await link.click();
        await expect(page, `${role}: «${label}» не должен перенаправлять`).toHaveURL(new RegExp(`${path}$`));
        await expect(page.getByRole('heading', { level: 1, name: label, exact: true }), `${role}: заголовок страницы «${label}»`).toBeVisible();
      });
    }
  });
}

test('employee: при попытке открыть очередь CSV недоступен', async ({ page }) => {
  await openAs(page, 'employee');
  // SPA-навигация по прямой ссылке проверяет защиту маршрута, сохраняя выбранную роль.
  await page.evaluate(() => { history.pushState({}, '', '/queue'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await expect(page, 'сотрудник перенаправляется с очереди').toHaveURL(/\/my$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Мои обращения' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Скачать CSV' }), 'CSV не должен отображаться сотруднику').toHaveCount(0);
});

test('ссылка на карточку открывает карточку своей роли (#203)', async ({ page }) => {
  // SPA-навигация по чужой ссылке: page.goto вернул бы сессию сотрудника.
  const follow = path => page.evaluate(to => { history.pushState({}, '', to); window.dispatchEvent(new PopStateEvent('popstate')); }, path);
  await openAs(page, 'employee');
  const first = page.locator('.complaint-list').getByRole('link', { name: /^A-\d+$/ }).first();
  await expect(first, 'в синтетических данных сотрудника должно быть обращение').toBeVisible();
  const number = (await first.textContent()).trim();
  await first.click();
  await expect(page.getByRole('heading', { level: 1, name: `Обращение ${number}` })).toBeVisible();
  const id = new URL(page.url()).pathname.slice('/my/'.length);
  expect(id, 'идентификатор карточки в адресе').toBeTruthy();
  await switchRole(page, 'manager');
  await expect(page, 'новый пользователь начинает со своей страницы').toHaveURL(/\/queue$/);
  await follow(`/my/${id}`);
  await expect(page, 'руководителю открыта та же карточка').toHaveURL(new RegExp(`/queue/${id}$`));
  await expect(page.getByRole('heading', { level: 1, name: `Обращение ${number}` })).toBeVisible();
  await switchRole(page, 'employee');
  await follow(`/queue/${id}`);
  await expect(page, 'сотруднику открыта та же карточка').toHaveURL(new RegExp(`/my/${id}$`));
  await expect(page.getByRole('heading', { level: 1, name: `Обращение ${number}` })).toBeVisible();
});

test('admin: обновление сводки работает, недоступных ссылок нет', async ({ page }) => {
  await openAs(page, 'admin');
  await expect(page.getByRole('heading', { level: 1, name: 'Сводка' })).toBeVisible();
  const refresh = page.getByRole('button', { name: 'Обновить сводку' });
  await expect(refresh).toBeVisible();
  const request = page.waitForResponse(response => response.url().endsWith('/summary') && response.request().method() === 'GET');
  await refresh.click();
  expect((await request).ok(), 'обновление сводки должно получить успешный ответ').toBe(true);
  await expect(refresh).toBeVisible();
  await expect(page.getByRole('main').locator('a[href^="/queue"]'), 'администратору не должны предлагаться недоступные ссылки очереди (#282)').toHaveCount(0);
  await expect(page.getByRole('main').getByText('Очередь доступна руководителю', { exact: true }).first(), 'сводка объясняет, кому доступна очередь (#282)').toBeVisible();
});
