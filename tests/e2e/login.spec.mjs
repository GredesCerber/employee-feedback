import { test, expect } from '@playwright/test';
import { logins } from './accounts.mjs';
import { signIn } from './session.mjs';

test('вход по паролю, отказ при неверном пароле, выход и смена пользователя', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Вход в систему' })).toBeVisible();
  await page.getByLabel('Логин (код или ФИО)').fill(logins.manager);
  await page.getByLabel('Пароль').fill('wrong-password');
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('Неверный логин или пароль.');
  await signIn(page, logins.manager);
  await expect(page.getByRole('heading', { name: 'Очередь обращений' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Очередь обращений' }), 'сессия переживает обновление страницы').toBeVisible();
  await page.getByRole('button', { name: 'Выйти' }).click();
  await signIn(page, logins.admin);
  await expect(page.getByRole('heading', { name: 'Сводка', exact: true })).toBeVisible();
});

test('администратор создаёт сотрудника, меняет ему пароль, и тот входит', async ({ page }) => {
  const name = `Новый сотрудник ${Date.now().toString(36)}`;
  await page.goto('/');
  await signIn(page, logins.admin);
  await page.getByRole('navigation', { name: 'Основное меню' }).getByRole('link', { name: 'Пользователи и права' }).click();
  await page.getByLabel('ФИО').fill(name);
  await page.getByLabel('Пароль (не меньше 8 знаков)').fill('First-password');
  await page.getByRole('button', { name: 'Добавить', exact: true }).click();
  const row = page.getByRole('table', { name: 'Пользователи' }).getByRole('row').filter({ hasText: name });
  await row.getByRole('button', { name: 'Сменить пароль' }).click();
  await row.getByLabel(/Новый пароль/).fill('Second-password');
  await row.getByRole('button', { name: 'Сохранить' }).click();
  await expect(page.getByText('Пароль изменён.')).toBeVisible();
  const login = (await row.getByRole('cell').first().textContent()).trim();
  await page.getByRole('button', { name: 'Выйти' }).click();
  for (const [password, ok] of [['First-password', false], ['Second-password', true]]) {
    await page.getByLabel('Логин (код или ФИО)').fill(login);
    await page.getByLabel('Пароль').fill(password);
    await page.getByRole('button', { name: 'Войти', exact: true }).click();
    if (ok) await expect(page.getByRole('heading', { name: 'Мои обращения' })).toBeVisible();
    else await expect(page.getByRole('alert')).toHaveText('Неверный логин или пароль.');
  }
  await expect(page.getByText(name)).toBeVisible();
});
