import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import type { Complaint } from '../src/features/complaint';
import { TestApp } from './testApp';

const contractPath = existsSync(resolve('contracts/api.yaml')) ? resolve('contracts/api.yaml') : resolve('../contracts/api.yaml');
const contract = JSON.parse(readFileSync(contractPath, 'utf8'));
const reference = contract.components.schemas.ReferenceData.examples[0];
const example: Complaint = contract.paths['/complaints'].post.responses['201'].content['application/json'].examples.routed.value;
const other: Complaint = { ...structuredClone(example), id: 'complaint-other', number: 'A-999', status: 'in_review' };
let item: Complaint;
let decisions: unknown[];

beforeEach(() => {
  item = { ...structuredClone(example), status: 'in_review' }; decisions = [];
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000');
  vi.stubGlobal('fetch', vi.fn(async (request: Request) => {
    const { pathname } = new URL(request.url);
    // Без задержки экран загрузки не появляется, и форма не создаётся заново, как в браузере.
    await new Promise(resolve => setTimeout(resolve, 20));
    if (pathname === '/reference-data') return Response.json(reference);
    if (pathname === `/complaints/${other.id}`) return Response.json(other);
    if (pathname.endsWith('/status')) item = { ...item, status: (await request.json()).status };
    if (pathname.endsWith('/undo')) item = { ...item, canUndo: false, undoExpiresAt: null, status: 'new' };
    if (pathname.endsWith('/decision')) decisions.push(await request.json());
    if (pathname.startsWith(`/complaints/${example.id}`)) return Response.json(item, { status: request.method === 'POST' ? 201 : 200 });
    return Response.json({ items: [], total: 0 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

/** Нажать кнопку и дождаться, пока карточка загрузится заново: прежняя форма исчезает со страницы. */
async function press(user: ReturnType<typeof userEvent.setup>, name: string, notice: string) {
  const before = await screen.findByRole('button', { name });
  await user.click(before);
  await waitFor(() => expect(before.isConnected).toBe(false));
  await screen.findByText(notice);
}
const field = async (label: string) => await screen.findByLabelText(label) as HTMLTextAreaElement;

it('набранное решение переживает назначение, комментарий и смену статуса', async () => {
  const user = userEvent.setup();
  render(<MemoryRouter initialEntries={[`/queue/${example.id}`]}><TestApp role="manager" /></MemoryRouter>);
  fireEvent.change(await field('Обоснование решения'), { target: { value: 'Длинное обоснование' } });
  fireEvent.change(await field('Дальнейшие действия (необязательно)'), { target: { value: 'Обновить бланк' } });
  fireEvent.change(await field('Комментарий или вопрос'), { target: { value: 'Черновик комментария' } });

  await press(user, 'Назначить', 'Ответственный назначен.');
  expect((await field('Обоснование решения')).value).toBe('Длинное обоснование');
  expect((await field('Комментарий или вопрос')).value).toBe('Черновик комментария');

  await press(user, 'Добавить комментарий', 'Комментарий добавлен.');
  expect((await field('Комментарий или вопрос')).value).toBe('');

  await press(user, 'Взять в работу', 'Статус обращения изменён.');
  await screen.findByRole('button', { name: 'Вернуть на рассмотрение' });
  expect((await field('Обоснование решения')).value).toBe('Длинное обоснование');
  expect((await field('Дальнейшие действия (необязательно)')).value).toBe('Обновить бланк');
});

it.each([['in_review', 'Назначить', 'Ответственный назначен.'], ['new', 'Начать рассмотрение', 'Статус обращения изменён.']] as const)(
  'текст отказа не превращается в «Реализовано»: %s, «%s»', async (status, button, notice) => {
    item = { ...item, status };
    const user = userEvent.setup();
    render(<MemoryRouter initialEntries={[`/queue/${example.id}`]}><TestApp role="manager" /></MemoryRouter>);
    await user.selectOptions(await screen.findByLabelText('Итог рассмотрения'), 'rejected');
    fireEvent.change(await field('Мотивированный отказ'), { target: { value: 'Нет бюджета' } });
    await press(user, button, notice);
    expect((await field('Мотивированный отказ')).value).toBe('Нет бюджета');
    await user.click(screen.getByRole('button', { name: 'Зафиксировать итог' }));
    await waitFor(() => expect(decisions).toEqual([{ outcome: 'rejected', explanation: 'Нет бюджета' }]));
  });

it('дальнейшие действия без обоснования возвращаются вместе со своим итогом', async () => {
  const user = userEvent.setup();
  render(<MemoryRouter initialEntries={[`/queue/${example.id}`]}><TestApp role="manager" /></MemoryRouter>);
  await user.selectOptions(await screen.findByLabelText('Итог рассмотрения'), 'rejected');
  fireEvent.change(await field('Дальнейшие действия (необязательно)'), { target: { value: 'Вернуться к вопросу весной' } });
  await press(user, 'Назначить', 'Ответственный назначен.');
  expect((await field('Дальнейшие действия (необязательно)')).value).toBe('Вернуться к вопросу весной');
  expect((screen.getByLabelText('Итог рассмотрения') as HTMLSelectElement).value).toBe('rejected');
  fireEvent.change(await field('Мотивированный отказ'), { target: { value: 'Нет бюджета' } });
  await user.click(screen.getByRole('button', { name: 'Зафиксировать итог' }));
  await waitFor(() => expect(decisions).toEqual([{ outcome: 'rejected', explanation: 'Нет бюджета', actions: 'Вернуться к вопросу весной' }]));
});

it('когда итог черновика больше недоступен, не возвращаются ни обоснование, ни дальнейшие действия', async () => {
  const user = userEvent.setup();
  render(<MemoryRouter initialEntries={[`/queue/${example.id}`]}><TestApp role="manager" /></MemoryRouter>);
  fireEvent.change(await field('Обоснование решения'), { target: { value: 'Бланк обновлён' } });
  fireEvent.change(await field('Дальнейшие действия (необязательно)'), { target: { value: 'Разослать новый бланк' } });
  // Пока форма открыта, обращение вернули в «Новое»: доступен только отказ.
  item = { ...item, status: 'new' };
  await press(user, 'Назначить', 'Ответственный назначен.');
  expect((await field('Мотивированный отказ')).value).toBe('');
  expect((await field('Дальнейшие действия (необязательно)')).value).toBe('');
});

it.each([
  ['без нового текста прежний черновик возвращается вместе со своим итогом', '', { outcome: 'implemented', explanation: 'Бланк обновлён', actions: 'Разослать новый бланк' }],
  ['новый текст заменяет прежний черновик', 'Нет бюджета', { outcome: 'rejected', explanation: 'Нет бюджета', actions: '' }],
])('отмена действия и новое начало рассмотрения: %s', async (_name, typed, expected) => {
  item = { ...item, canUndo: true, undoExpiresAt: new Date(Date.now() + 60_000).toISOString() };
  const user = userEvent.setup();
  render(<MemoryRouter initialEntries={[`/queue/${example.id}`]}><TestApp role="manager" /></MemoryRouter>);
  fireEvent.change(await field('Обоснование решения'), { target: { value: 'Бланк обновлён' } });
  fireEvent.change(await field('Дальнейшие действия (необязательно)'), { target: { value: 'Разослать новый бланк' } });
  await press(user, 'Отменить действие', 'Последнее действие отменено.');
  expect((await field('Мотивированный отказ')).value).toBe('');
  expect((await field('Дальнейшие действия (необязательно)')).value).toBe('');
  if (typed) fireEvent.change(await field('Мотивированный отказ'), { target: { value: typed } });
  // Комментарий в промежутке не затрагивает черновик решения.
  fireEvent.change(await field('Комментарий или вопрос'), { target: { value: 'Уточняем' } });
  await press(user, 'Добавить комментарий', 'Комментарий добавлен.');
  await press(user, 'Начать рассмотрение', 'Статус обращения изменён.');
  expect((await screen.findByLabelText('Итог рассмотрения') as HTMLSelectElement).value).toBe(expected.outcome);
  expect((document.getElementById('explanation') as HTMLTextAreaElement).value).toBe(expected.explanation);
  expect((await field('Дальнейшие действия (необязательно)')).value).toBe(expected.actions);
  expect((await field('Комментарий или вопрос')).value).toBe('');
});

it('при смене итога в списке обоснование и дальнейшие действия остаются в форме', async () => {
  const user = userEvent.setup();
  render(<MemoryRouter initialEntries={[`/queue/${example.id}`]}><TestApp role="manager" /></MemoryRouter>);
  fireEvent.change(await field('Обоснование решения'), { target: { value: 'Проверили на складе' } });
  fireEvent.change(await field('Дальнейшие действия (необязательно)'), { target: { value: 'Обновить бланк' } });
  await user.selectOptions(screen.getByLabelText('Итог рассмотрения'), 'rejected');
  expect((await field('Мотивированный отказ')).value).toBe('Проверили на складе');
  expect((await field('Дальнейшие действия (необязательно)')).value).toBe('Обновить бланк');
});

it('без набранного текста после начала рассмотрения предлагается первый доступный итог', async () => {
  item = { ...item, status: 'new' };
  const user = userEvent.setup();
  render(<MemoryRouter initialEntries={[`/queue/${example.id}`]}><TestApp role="manager" /></MemoryRouter>);
  await press(user, 'Начать рассмотрение', 'Статус обращения изменён.');
  expect((await screen.findByLabelText('Итог рассмотрения') as HTMLSelectElement).value).toBe('implemented');
});

it('отправленный комментарий не возвращается черновиком после перехода на другую карточку', async () => {
  let go: (path: string) => void = () => undefined;
  function Navigator() { const navigate = useNavigate(); go = path => { void navigate(path); }; return null; }
  const user = userEvent.setup();
  render(<MemoryRouter initialEntries={[`/queue/${example.id}`]}><Navigator /><TestApp role="manager" /></MemoryRouter>);
  fireEvent.change(await field('Комментарий или вопрос'), { target: { value: 'Уже отправлено' } });
  await user.click(screen.getByRole('button', { name: 'Добавить комментарий' }));
  await act(async () => { go(`/queue/${other.id}`); });
  await screen.findByText('A-999');
  await act(async () => { go(`/queue/${example.id}`); });
  await screen.findByText(example.number);
  expect((await field('Комментарий или вопрос')).value).toBe('');
});
