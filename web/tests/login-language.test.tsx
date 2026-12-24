import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import Root from '../src/app/Root';
import { LOCALE_STORAGE_KEY } from '../src/i18n/locale';
import { writeAuthSession } from '../src/api/client';
import { roleSession } from './testApp';
import { chooseLanguage, currentLanguage, LANGUAGE_GROUP } from './language';

const open = () => render(<MemoryRouter><Root /></MemoryRouter>);

beforeEach(() => {
  localStorage.clear();
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000');
  vi.stubGlobal('fetch', vi.fn(async (request: Request) => {
    if (new URL(request.url).pathname === '/auth/login') return Response.json(roleSession('employee'));
    return Response.json({ items: [], page: 1, pageSize: 20, total: 0, departments: [], categories: [], assignees: [] });
  }));
});
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('#345 выбор языка на экране входа', () => {
  it('переключение языка меняет тексты экрана входа и сохраняется', async () => {
    const user = userEvent.setup();
    open();
    expect(screen.getByRole('heading', { level: 1, name: 'Вход в систему' })).toBeTruthy();
    await chooseLanguage(user, 'en');
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in' })).toBeTruthy();
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('en');
    await chooseLanguage(user, 'kk');
    expect(screen.getByRole('heading', { level: 1, name: 'Жүйеге кіру' })).toBeTruthy();
    expect(document.documentElement.lang).toBe('kk');
  });

  it('выбранный язык остаётся после входа и после перезагрузки', async () => {
    const user = userEvent.setup();
    open();
    await chooseLanguage(user, 'en');
    const [login, password] = [...document.querySelectorAll('input')];
    await user.type(login!, 'employee-1');
    await user.type(password!, 'Password-1');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('group', { name: LANGUAGE_GROUP });
    expect(currentLanguage()).toBe('en');
    cleanup();
    writeAuthSession(null);
    open();
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in' })).toBeTruthy();
    expect(currentLanguage()).toBe('en');
  });
});
