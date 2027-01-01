import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BrowserRouter, MemoryRouter } from 'react-router-dom';
import { TestApp } from './testApp';
import { openStep } from './submitSteps';

const contractPath = existsSync(resolve('contracts/api.yaml')) ? resolve('contracts/api.yaml') : resolve('../contracts/api.yaml');
const contract = JSON.parse(readFileSync(contractPath, 'utf8'));
const reference = contract.components.schemas.ReferenceData.examples[0];
const example = contract.paths['/complaints'].post.responses['201'].content['application/json'].examples.routed.value;

beforeEach(() => {
  sessionStorage.clear();
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000');
  vi.stubGlobal('fetch', vi.fn(async (request: Request) => {
    const url = new URL(request.url);
    if (url.pathname === '/reference-data') return Response.json(reference);
    if (url.pathname === '/complaints' && request.method === 'POST') return Response.json(example, { status: 201 });
    return Response.json({ items: [], total: 0, limit: 20, offset: 0 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const openForm = async () => {
  render(<MemoryRouter initialEntries={['/submit']}><TestApp /></MemoryRouter>);
  return await screen.findByLabelText('Описание') as HTMLTextAreaElement;
};

it('«Новое обращение» в меню открывает пустую форму после отправки', async () => {
  const user = userEvent.setup();
  fireEvent.change(await openForm(), { target: { value: 'Не найти бланк заявки' } });
  openStep(2);
  await user.selectOptions(screen.getByLabelText('Категория'), reference.categories[0].id);
  openStep(3);
  await user.click(screen.getByRole('button', { name: 'Отправить обращение' }));
  await screen.findByRole('heading', { level: 1, name: 'Обращение зарегистрировано' });
  await user.click(screen.getByRole('link', { name: 'Новое обращение' }));
  expect((await screen.findByLabelText('Описание') as HTMLTextAreaElement).value).toBe('');
  expect((screen.getByLabelText('Категория') as HTMLSelectElement).value).toBe('');
  expect(screen.queryByRole('heading', { name: 'Обращение зарегистрировано' })).toBeNull();
});

it('«Новое обращение» в меню не стирает ещё не отправленный текст', async () => {
  const user = userEvent.setup();
  fireEvent.change(await openForm(), { target: { value: 'Не найти бланк заявки' } });
  await user.click(screen.getByRole('link', { name: 'Новое обращение' }));
  expect((screen.getByLabelText('Описание') as HTMLTextAreaElement).value).toBe('Не найти бланк заявки');
});

it('ссылка «Перейти к содержимому» не убирает номер отправленного обращения', async () => {
  const user = userEvent.setup();
  window.history.replaceState(null, '', '/my');
  render(<BrowserRouter><TestApp /></BrowserRouter>);
  await user.click(await screen.findByRole('link', { name: 'Новое обращение' }));
  fireEvent.change(await screen.findByLabelText('Описание'), { target: { value: 'Не найти бланк заявки' } });
  openStep(2);
  await user.selectOptions(screen.getByLabelText('Категория'), reference.categories[0].id);
  openStep(3);
  await user.click(screen.getByRole('button', { name: 'Отправить обращение' }));
  await screen.findByRole('heading', { level: 1, name: 'Обращение зарегистрировано' });
  await user.click(screen.getByRole('link', { name: 'Перейти к содержимому' }));
  await waitFor(() => expect(window.location.hash).toBe('#main'));
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(screen.getByRole('heading', { level: 1, name: 'Обращение зарегистрировано' })).toBeTruthy();
  window.history.replaceState(null, '', '/');
});
