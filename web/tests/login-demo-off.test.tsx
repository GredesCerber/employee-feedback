import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import Root from '../src/app/Root';

const requests: string[] = [];
beforeEach(() => {
  requests.length = 0;
  localStorage.clear();
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000');
  // Demo mode off: the server offers no demo accounts.
  vi.stubGlobal('fetch', vi.fn(async (request: Request) => {
    const path = new URL(request.url).pathname;
    requests.push(path);
    if (path === '/demo-accounts') return Response.json({ items: [], demoMode: false });
    // Like the server without demo mode: only a signed token is accepted.
    if (request.headers.get('authorization') !== 'Bearer signed-token') {
      return Response.json({ code: 'UNAUTHENTICATED', message: 'Войдите по логину и паролю.', requestId: 'r' }, { status: 401 });
    }
    if (path === '/session') return Response.json({ id: 'employee-1', role: 'employee', name: 'Сотрудник' });
    return Response.json({ code: 'NOT_FOUND', message: 'Не найдено.', requestId: 'r' }, { status: 404 });
  }));
});
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const open = () => render(<BrowserRouter><Root /></BrowserRouter>);
const passwordOnly = async () => {
  await waitFor(() => expect(screen.queryAllByRole('button', { name: /Войти как/ })).toHaveLength(0));
  expect(screen.getByLabelText('Пароль')).toBeTruthy();
  expect(screen.queryByText('Или быстро выберите роль для демонстрации:')).toBeNull();
};

describe('экран входа при выключенном режиме демо', () => {
  it('offers only sign-in with login and password', async () => {
    open();
    await passwordOnly();
  });

  it('returns a remembered demo identity without a password session to the login screen', async () => {
    localStorage.setItem('demo-session', 'admin-1');
    open();
    await screen.findByRole('heading', { name: 'Вход в систему' });
    await passwordOnly();
    expect(localStorage.getItem('demo-session')).toBeNull();
  });

  it('hides the demo role switcher in a password session', async () => {
    localStorage.setItem('demo-session', 'employee-1');
    localStorage.setItem('auth-session', JSON.stringify({ userId: 'employee-1', token: 'signed-token' }));
    open();
    await waitFor(() => expect(requests).toContain('/demo-accounts'));
    await waitFor(() => expect(screen.queryByRole('combobox', { name: 'Демонстрационная роль' })).toBeNull());
    expect(screen.getByRole('button', { name: 'Выйти' })).toBeTruthy();
  });
});
