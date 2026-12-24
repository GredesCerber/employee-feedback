import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import Root from '../src/app/Root';
import { readAuthSession, writeAuthSession } from '../src/api/client';
import type { Role } from '../src/app/session';
import { requestUser, roleSession } from './testApp';

let loginRole: Role;
let sessionStatus: number;
let expired: boolean;
let requests: Request[];
const open = () => render(<MemoryRouter><Root /></MemoryRouter>);

beforeEach(() => {
  localStorage.clear();
  loginRole = 'manager'; sessionStatus = 200; expired = false; requests = [];
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000');
  vi.stubGlobal('fetch', vi.fn(async (request: Request) => {
    requests.push(request);
    if (expired) return Response.json({ code: 'UNAUTHENTICATED', message: 'Сессия недействительна, войдите снова.' }, { status: 401 });
    if (new URL(request.url).pathname === '/auth/login') return Response.json(roleSession(loginRole));
    if (sessionStatus !== 200 && new URL(request.url).pathname === '/session') return Response.json({ code: 'UNAUTHENTICATED', message: 'Сессия недействительна, войдите снова.' }, { status: sessionStatus });
    return Response.json({ items: [], page: 1, pageSize: 20, total: 0, departments: [], categories: [], assignees: [] });
  }));
});
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const signIn = async (login: string) => {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Логин (код или ФИО)'), login);
  await user.type(screen.getByLabelText('Пароль'), 'Password-1');
  await user.click(screen.getByRole('button', { name: 'Войти' }));
  return user;
};

describe('#288 вход и выход', () => {
  it('без сессии показывает только вход по логину и паролю', () => {
    open();
    expect(screen.getByRole('heading', { level: 1, name: 'Вход в систему' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /Войти/ })).toHaveLength(1);
    expect(screen.queryByRole('navigation', { name: 'Основное меню' })).toBeNull();
    // Экран входа ничего не спрашивает у сервера: список людей посторонним не виден.
    expect(requests).toHaveLength(0);
  });

  it('вход руководителем открывает очередь, выход сообщает серверу и возвращает на экран входа', async () => {
    open();
    const user = await signIn('manager-1');
    const nav = await screen.findByRole('navigation', { name: 'Основное меню' });
    expect(within(nav).getByRole('link', { name: 'Очередь обращений' })).toBeTruthy();
    expect(readAuthSession()).toEqual(roleSession('manager'));
    await user.click(screen.getByRole('button', { name: 'Выйти' }));
    expect(readAuthSession()).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Вход в систему' })).toBeTruthy();
    const logout = requests.find(request => new URL(request.url).pathname === '/auth/logout');
    expect(requestUser(logout!)).toBe('manager-1');
  });

  it('после выхода следующий вошедший начинает со своей страницы, без сообщения о чужой', async () => {
    open();
    const user = await signIn('manager-1');
    await screen.findByRole('heading', { level: 1, name: 'Очередь обращений' });
    await user.click(screen.getByRole('button', { name: 'Выйти' }));
    loginRole = 'employee';
    await signIn('employee-1');
    expect(await screen.findByRole('heading', { level: 1, name: 'Мои обращения' })).toBeTruthy();
    expect(screen.queryByRole('status', { name: 'Ограничение доступа' })).toBeNull();
  });

  it('запомненная сессия пропускает экран входа, истёкшая возвращает на него', async () => {
    writeAuthSession(roleSession('manager'));
    open();
    expect(await screen.findByRole('link', { name: 'Дашборд' })).toBeTruthy();
    cleanup();
    sessionStatus = 401;
    open();
    expect(await screen.findByRole('heading', { level: 1, name: 'Вход в систему' })).toBeTruthy();
    expect(readAuthSession()).toBeNull();
  });

  it('сессия истекла в открытой вкладке: следующий запрос возвращает на экран входа', async () => {
    writeAuthSession(roleSession('employee'));
    open();
    const user = userEvent.setup();
    await screen.findByRole('heading', { level: 1, name: 'Мои обращения' });
    expired = true;
    await user.click(screen.getByRole('link', { name: 'Новое обращение' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Вход в систему' })).toBeTruthy();
    expect(readAuthSession()).toBeNull();
  });

  it('переходы по страницам не перепроверяют сессию каждый раз', async () => {
    writeAuthSession(roleSession('employee'));
    open();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('link', { name: 'Новое обращение' }));
    await user.click(screen.getByRole('link', { name: 'Мои обращения' }));
    expect(requests.filter(request => new URL(request.url).pathname === '/session')).toHaveLength(1);
  });

  it('старые записи браузера не дают войти', () => {
    localStorage.setItem('demo-session', 'admin-1');
    localStorage.setItem('auth-session', JSON.stringify({ userId: 'admin-1', token: 'x' }));
    open();
    expect(screen.getByRole('heading', { level: 1, name: 'Вход в систему' })).toBeTruthy();
  });
});
