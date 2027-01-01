// Вход в браузерных тестах: учётные записи с паролем создаёт start-api.mjs, роль меняется выходом и новым входом.
import { expect } from '@playwright/test';
import { logins, PASSWORD } from './accounts.mjs';

export async function signIn(page, login) {
  // Без подписей: этим же способом входят тесты с английским и казахским интерфейсом.
  const form = page.locator('form.login-password');
  await form.locator('input[autocomplete="username"]').fill(login);
  await form.locator('input[type="password"]').fill(PASSWORD);
  await form.locator('button[type="submit"]').click();
  await expect(page.locator('.logout-button')).toBeVisible();
}

/** Выйти и войти под другой ролью через экран входа. */
export async function switchRole(page, role) {
  await page.locator('.logout-button').click();
  await signIn(page, logins[role]);
}

async function session(page, login) {
  const response = await page.request.post('/api/auth/login', { data: { login, password: PASSWORD } });
  expect(response.ok(), `вход ${login}: ${response.status()}`).toBe(true);
  return response.json();
}
/** Заголовок для прямых запросов к API от имени пользователя. */
export const authHeaders = async (page, login) => ({ Authorization: `Bearer ${(await session(page, login)).token}` });

/** Каждый page.goto начинается с запомненной сессией этой роли; сам экран входа проверяет login.spec.mjs. */
export async function startAs(page, role) {
  const { token, user } = await session(page, logins[role]);
  await page.addInitScript(value => localStorage.setItem('auth-session', value), JSON.stringify({ token, user: { id: user.id, name: user.name, role: user.role } }));
}

/** Шаг формы подачи: 1 — описание, 2 — категория, 3 — проверка и отправка. */
export async function formStep(page, step) {
  await page.locator('.submit-steps button').nth(step - 1).click();
}
