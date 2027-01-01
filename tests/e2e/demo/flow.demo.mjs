// Демо целиком: собранные файлы раздаются под /employee-feedback/, весь путь обращения проходит в трёх ролях.
import { test, expect } from '@playwright/test';

const base = '/employee-feedback';
let outside, errors;
test.beforeEach(({ page, baseURL }) => {
  outside = []; errors = [];
  page.on('request', request => { if (!request.url().startsWith(baseURL) && !request.url().startsWith('data:')) outside.push(request.url()); });
  page.on('pageerror', error => errors.push(error.message));
});
test.afterEach(() => { expect(outside, 'запросы наружу').toEqual([]); expect(errors, 'ошибки страницы').toEqual([]); });

const role = (page, name) => page.getByRole('group', { name: /Роль в демо|Demo role|Демодағы рөл/ }).getByRole('button', { name, exact: true });
const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test('подача → работа → решение → автор видит итог → сводка → сброс', async ({ page }) => {
  await page.goto('');
  await expect(page.getByText('Это проект с хакатона, а не сайт какой-либо компании.')).toBeVisible();
  await page.getByRole('button', { name: /Подать обращение и следить/ }).click();
  await page.getByRole('navigation', { name: 'Основное меню' }).getByRole('link', { name: 'Новое обращение' }).click();
  await page.getByLabel('Описание', { exact: true }).fill('Отчёт за месяц приходится собирать вручную из трёх таблиц.');
  await page.getByRole('button', { name: 'Далее' }).click();
  await page.getByLabel('Категория', { exact: true }).selectOption('it');

  // Черновик и шаг формы переживают перезагрузку внутренней страницы.
  await page.reload();
  await expect(page).toHaveURL(`${base}/submit`);
  await expect(page.getByLabel('Категория', { exact: true })).toHaveValue('it');
  await page.getByRole('button', { name: 'Далее' }).click();
  await page.getByRole('button', { name: 'Отправить обращение' }).click();
  await page.getByRole('link', { name: 'Открыть обращение' }).click();
  await expect(page.getByRole('heading', { name: 'Обращение A-021' })).toBeVisible();

  await role(page, 'Руководитель').click();
  await expect(page).toHaveURL(`${base}/queue/complaint-21`);
  await page.getByRole('button', { name: 'Начать рассмотрение' }).click();
  await page.getByRole('button', { name: 'Взять в работу' }).click();
  await expect(page.locator('.detail-header .status-badge')).toHaveText('В работе');
  await page.getByLabel('Обоснование решения').fill('Таблицы объединены, отчёт собирается сам.');
  await page.getByRole('button', { name: 'Зафиксировать итог' }).click();
  await expect(page.locator('.detail-header .status-badge')).toHaveText('Реализовано');

  await role(page, 'Сотрудник').click();
  await expect(page).toHaveURL(`${base}/my/complaint-21`);
  await expect(page.locator('.detail-header .status-badge')).toHaveText('Реализовано');
  await expect(page.getByText('Таблицы объединены, отчёт собирается сам.').first()).toBeVisible();

  await role(page, 'Администратор').click();
  await expect(page).toHaveURL(`${base}/summary`);
  await expect(page.getByRole('main')).toContainText('21');

  await page.getByRole('button', { name: 'Сбросить данные' }).click();
  await expect(page.getByText('Исходные данные возвращены.')).toBeVisible();
  await role(page, 'Руководитель').click();
  await expect(page.getByText('Найдено: 20 из 20')).toBeVisible();
});

test('внутренние страницы открываются и перезагружаются по прямому адресу', async ({ page }) => {
  await page.goto('');
  for (const [name, path] of [['Сотрудник', 'my/complaint-1'], ['Руководитель', 'queue?status=new'], ['Руководитель', 'dashboard'], ['Администратор', 'admin'], ['Администратор', 'improvements']]) {
    await role(page, name).click();
    await expect(role(page, name)).toHaveAttribute('aria-pressed', 'true');
    await page.goto(path);
    await page.reload();
    await expect(page).toHaveURL(`${base}/${path}`);
    await expect(page.locator('main h1')).toBeVisible();
  }
});

test('карта — схема без внешних плиток, точка выбирается', async ({ page }) => {
  await page.goto('');
  await role(page, 'Сотрудник').click();
  await page.goto('submit');
  await page.locator('.submit-steps button').nth(2).click();
  await page.locator('summary', { hasText: 'Место' }).click();
  await expect(page.getByText('Демо: схема вместо карты')).toBeVisible();
  await page.locator('.map-picker-canvas').click({ position: { x: 120, y: 100 } });
  await expect(page.getByLabel('Широта')).not.toHaveValue('');
});

for (const [language, employee, manager, admin] of [['en', 'Employee', 'Manager', 'Administrator'], ['ru', 'Сотрудник', 'Руководитель', 'Администратор'], ['kk', 'Қызметкер', 'Басшы', 'Әкімші']]) {
  for (const width of [320, 390]) test(`телефон ${width}px, ${language}: экраны не шире страницы`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.addInitScript(value => localStorage.setItem('employee-feedback-demo:employee-feedback.locale', value), language);
    await page.goto('');
    expect(await noOverflow(page), 'выбор роли').toBe(true);
    for (const name of [employee, manager, admin]) {
      await role(page, name).click();
      await expect(role(page, name)).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('main h1')).toBeVisible();
      expect(await noOverflow(page), name).toBe(true);
    }
  });
}
