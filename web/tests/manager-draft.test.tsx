import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type { Complaint } from '../src/features/complaint';
import { TestApp } from './testApp';

const contractPath = existsSync(resolve('contracts/api.yaml')) ? resolve('contracts/api.yaml') : resolve('../contracts/api.yaml');
const contract = JSON.parse(readFileSync(contractPath, 'utf8'));
const reference = contract.components.schemas.ReferenceData.examples[0];
const example: Complaint = contract.paths['/complaints'].post.responses['201'].content['application/json'].examples.routed.value;
let item: Complaint;

beforeEach(() => {
  item = { ...structuredClone(example), status: 'in_review' };
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000');
  vi.stubGlobal('fetch', vi.fn(async (request: Request) => {
    const { pathname } = new URL(request.url);
    if (pathname === '/reference-data') return Response.json(reference);
    if (pathname.endsWith('/status')) item = { ...item, status: 'in_progress' };
    if (pathname.startsWith(`/complaints/${example.id}`)) return Response.json(item, { status: request.method === 'POST' ? 201 : 200 });
    return Response.json({ items: [], total: 0 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const field = async (label: string) => await screen.findByLabelText(label) as HTMLTextAreaElement;

it('набранное решение переживает назначение, комментарий и смену статуса', async () => {
  const user = userEvent.setup();
  render(<MemoryRouter initialEntries={[`/queue/${example.id}`]}><TestApp role="manager" /></MemoryRouter>);
  fireEvent.change(await field('Обоснование решения'), { target: { value: 'Длинное обоснование' } });
  fireEvent.change(await field('Дальнейшие действия (необязательно)'), { target: { value: 'Обновить бланк' } });
  fireEvent.change(await field('Комментарий или вопрос'), { target: { value: 'Черновик комментария' } });

  await user.click(await screen.findByRole('button', { name: 'Назначить' }));
  await screen.findByText('Ответственный назначен.');
  expect((await field('Обоснование решения')).value).toBe('Длинное обоснование');
  expect((await field('Комментарий или вопрос')).value).toBe('Черновик комментария');

  await user.click(screen.getByRole('button', { name: 'Добавить комментарий' }));
  await screen.findByText('Комментарий добавлен.');
  expect((await field('Комментарий или вопрос')).value).toBe('');

  await user.click(screen.getByRole('button', { name: 'Взять в работу' }));
  await screen.findByText('Статус обращения изменён.');
  await screen.findByRole('button', { name: 'Вернуть на рассмотрение' });
  expect((await field('Обоснование решения')).value).toBe('Длинное обоснование');
  expect((await field('Дальнейшие действия (необязательно)')).value).toBe('Обновить бланк');
});
