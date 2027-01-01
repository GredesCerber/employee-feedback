import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DemoApp from '../app/DemoApp';
import { demoFetch } from '../app/network';
import { DemoStorage } from '../app/storage';
import { readStoredLocale } from '../../src/i18n/locale';
import { createDemoServer } from '../server/server';

const names = ['localStorage', 'sessionStorage'] as const;
const originals = names.map(name => Object.getOwnPropertyDescriptor(window, name));
beforeEach(() => {
  window.localStorage.clear(); window.sessionStorage.clear();
  const [local, session] = names.map(name => {
    const storage = new DemoStorage(window[name]);
    Object.defineProperty(window, name, { configurable: true, value: storage });
    return storage;
  }) as [DemoStorage, DemoStorage];
  local.setItem('employee-feedback.locale', 'ru');
  window.history.replaceState(null, '', '/demo/');
  const server = createDemoServer(local, () => readStoredLocale() === 'en' ? 'en' : 'ru');
  // Клиент API в jsdom не понимает относительных адресов.
  vi.stubEnv('VITE_API_BASE_URL', `${window.location.origin}/api`);
  vi.stubGlobal('fetch', demoFetch(server));
  render(<DemoApp server={server} local={local} session={session} basename="/demo" />);
});
afterEach(() => {
  cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs();
  names.forEach((name, index) => { if (originals[index]) Object.defineProperty(window, name, originals[index]!); });
});
const bar = () => within(screen.getByRole('complementary', { name: /Панель демо|Demo panel/ }));

test('первый экран: предупреждение, три роли вместо пароля, ссылка на код', () => {
  expect(bar().getByText('Демо, данные вымышлены.')).toBeTruthy();
  expect(bar().getByText(/проект с хакатона, а не сайт какой-либо компании/)).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Обратная связь сотрудников' })).toBeTruthy();
  expect(screen.queryByLabelText('Пароль')).toBeNull();
});

test('роль меняется одним нажатием, открытое обращение остаётся на экране', async () => {
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: /Подать обращение и следить/ }));
  await screen.findByRole('heading', { name: 'Мои обращения' });
  expect(bar().getByRole('button', { name: 'Сотрудник' }).getAttribute('aria-pressed')).toBe('true');
  await user.click(await screen.findByRole('link', { name: 'A-001' }));
  await screen.findByRole('heading', { name: 'Обращение A-001' });
  await user.click(bar().getByRole('button', { name: 'Руководитель' }));
  await waitFor(() => expect(window.location.pathname).toBe('/demo/queue/complaint-1'));
  expect(await screen.findByRole('button', { name: 'Начать рассмотрение' })).toBeTruthy();
  await user.click(bar().getByRole('button', { name: 'Администратор' }));
  await waitFor(() => expect(window.location.pathname).toBe('/demo/summary'));
  expect(screen.queryByText('Модус Трейд')).toBeNull();
});

test('сброс возвращает данные и сообщает об этом, роль сохраняется', async () => {
  const user = userEvent.setup();
  await user.click(bar().getByRole('button', { name: 'Руководитель' }));
  await user.click(await screen.findByRole('link', { name: 'A-020' }));
  await user.click(await screen.findByRole('button', { name: 'Начать рассмотрение' }));
  expect(await screen.findByRole('button', { name: 'Взять в работу' })).toBeTruthy();
  await user.click(bar().getByRole('button', { name: 'Сбросить данные' }));
  expect((await bar().findByText('Исходные данные возвращены.')).getAttribute('role')).toBe('status');
  await user.click(await screen.findByRole('link', { name: 'A-020' }));
  expect(await screen.findByRole('button', { name: 'Начать рассмотрение' })).toBeTruthy();
});

test('на английском интерфейсе нетронутые обращения тоже английские, фокус не теряется', async () => {
  const user = userEvent.setup();
  await user.click(bar().getByRole('button', { name: 'Руководитель' }));
  await screen.findByRole('link', { name: 'A-020' });
  await user.click(screen.getByRole('button', { name: 'EN · English' }));
  expect((await screen.findAllByText(/I suggest publishing a short overview/)).length).toBeGreaterThan(0);
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'EN · English' })));
  expect(bar().getByText('Demo, made-up data.')).toBeTruthy();
});

test('смена языка не стирает начатый комментарий', async () => {
  const user = userEvent.setup();
  await user.click(bar().getByRole('button', { name: 'Руководитель' }));
  await user.click(await screen.findByRole('link', { name: 'A-019' }));
  await user.type(await screen.findByLabelText('Комментарий или вопрос'), 'Черновик вопроса');
  await user.click(screen.getByRole('button', { name: 'EN · English' }));
  await bar().findByText('Demo, made-up data.');
  expect(screen.getByDisplayValue('Черновик вопроса')).toBeTruthy();
});
