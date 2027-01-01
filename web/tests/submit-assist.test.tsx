import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { TestApp } from './testApp';
import { openStep } from './submitSteps';

// #128 (идея #83): похожие обращения и «Подсказать категорию» в форме подачи. Подменённый fetch, без сети.
const categories = [
  { id: 'cross_department', name: 'Межотдельное взаимодействие', dueInDays: 7, assigneeId: null },
  { id: 'it_support', name: 'ИТ и доступы', dueInDays: 3, assigneeId: null },
  { id: 'it', name: 'ИТ и технологии', dueInDays: 3, assigneeId: null },
];
const text = 'Склад не передаёт данные о приёмке отделу закупок вовремя';
type Mode = 'ok' | 'empty' | 'server' | 'network' | 'rate' | 'none';
let mode: { similar: Mode; suggest: Mode };
let requests: { path: string; search: string; text: string }[];
let created: unknown[];
let suggestGate: Promise<void> | undefined;
let suggested: { id: string; name: string };

beforeEach(() => {
  sessionStorage.clear(); // черновик формы подачи (#312 A2) не переходит между тестами
  mode = { similar: 'ok', suggest: 'ok' }; requests = []; created = []; suggestGate = undefined; suggested = { id: 'it_support', name: 'ИТ и доступы' };
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000');
  vi.stubGlobal('fetch', vi.fn(async (request: Request) => {
    const url = new URL(request.url);
    if (url.pathname === '/reference-data') return Response.json({ categories, departments: [], assignees: [] });
    if (request.method === 'POST' && url.pathname === '/complaints') { created.push(await request.json()); return Response.json({ id: 'c-1', number: 'A-100', nextAction: 'ok' }, { status: 201 }); }
    const key = url.pathname === '/complaints/similar' ? 'similar' : url.pathname === '/complaints/suggest-category' ? 'suggest' : undefined;
    if (!key) return Response.json({});
    requests.push({ path: url.pathname, search: url.search, text: ((await request.json()) as { text: string }).text });
    if (key === 'suggest') await suggestGate;
    const current = mode[key];
    if (current === 'network') throw new TypeError('Failed to fetch');
    if (current === 'server') return Response.json({ code: 'INTERNAL_ERROR', message: 'boom' }, { status: 500 });
    if (current === 'rate') return Response.json({ code: 'RATE_LIMITED', message: 'slow' }, { status: 429, headers: { 'Retry-After': '3' } });
    if (key === 'similar') return Response.json({ items: current === 'empty' ? [] : [
      { id: 'a-1', number: 'A-001', categoryId: 'cross_department', categoryName: 'Межотдельное взаимодействие', status: 'in_review', score: 0.8 },
      { id: 'a-2', number: 'A-007', categoryId: 'it_support', categoryName: 'ИТ и доступы', status: 'closed', score: 0.3 },
    ] });
    return Response.json(current === 'none' ? { category: null, source: 'none' } : { category: suggested, source: 'rules' });
  }));
});
afterEach(() => { cleanup(); localStorage.removeItem('employee-feedback.locale'); vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

async function openForm() {
  const user = userEvent.setup();
  render(<MemoryRouter initialEntries={['/submit']}><TestApp /></MemoryRouter>);
  const description = await screen.findByLabelText('Описание');
  return { user, description: description as HTMLTextAreaElement };
}
const similarCalls = () => requests.filter(item => item.path === '/complaints/similar');

describe('#128 similar complaints', () => {
  it('shows up to 3 similar complaints (number, category, status) 500 ms after typing, not before', async () => {
    const { description } = await openForm();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.change(description, { target: { value: text } });
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(similarCalls()).toHaveLength(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });
    const list = await screen.findByRole('list', { name: 'Похожие обращения' });
    expect(similarCalls()).toHaveLength(1);
    expect(similarCalls()[0]!.text).toBe(text);
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]!.textContent).toMatch(/A-001/);
    expect(items[0]!.textContent).toMatch(/Межотдельное взаимодействие/);
    expect(items[0]!.textContent).toMatch(/На рассмотрении/);
    expect(items[1]!.textContent).toMatch(/Закрыто/);
  });

  it('debounces: only the last text is requested, and short text (10 characters or fewer) is not', async () => {
    const { description } = await openForm();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.change(description, { target: { value: 'коротко 10' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(800); });
    expect(similarCalls()).toHaveLength(0);
    fireEvent.change(description, { target: { value: 'Склад не передаёт данные о приёмке' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    fireEvent.change(description, { target: { value: text } });
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(similarCalls().map(item => item.text)).toEqual([text]);
  });

  it('sends the longest allowed text whole, in the request body', async () => {
    const { description } = await openForm();
    const longest = 'ж'.repeat(5000);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.change(description, { target: { value: longest } });
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    openStep(2);
    fireEvent.click(screen.getByRole('button', { name: 'Подсказать категорию' }));
    await waitFor(() => expect(requests.map(item => item.path)).toEqual(['/complaints/similar', '/complaints/suggest-category']));
    expect(requests.every(item => item.text === longest && item.search === '')).toBe(true);
  });

  it('shows nothing when there are no matches', async () => {
    mode.similar = 'empty';
    const { description } = await openForm();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.change(description, { target: { value: text } });
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    expect(similarCalls()).toHaveLength(1);
    expect(screen.queryByRole('list', { name: 'Похожие обращения' })).toBeNull();
  });
});

describe('#128 category suggestion', () => {
  it('fills the category from the API with a badge that says it came from rules, not from a model', async () => {
    const { user, description } = await openForm();
    openStep(2);
    expect((screen.getByRole('button', { name: 'Подсказать категорию' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(description, { target: { value: text } });
    await user.click(screen.getByRole('button', { name: 'Подсказать категорию' }));
    await waitFor(() => expect((screen.getByLabelText('Категория') as HTMLSelectElement).value).toBe('it_support'));
    const note = screen.getByRole('status', { name: 'Подсказка категории' });
    expect(note.textContent).toMatch(/ИТ и доступы/);
    const badge = note.querySelector('.source-badge');
    expect(badge?.textContent).toMatch(/Правила \(без ИИ\)/);
    expect(badge?.textContent).toMatch(/локальные правила/);
    expect(badge?.textContent).toMatch(/не живая модель/);
  });

  it('does not overwrite a category the user already chose; applies it only on click', async () => {
    const { user, description } = await openForm();
    openStep(2);
    await user.selectOptions(screen.getByLabelText('Категория'), 'cross_department');
    fireEvent.change(description, { target: { value: text } });
    await user.click(screen.getByRole('button', { name: 'Подсказать категорию' }));
    const note = await screen.findByRole('status', { name: 'Подсказка категории' });
    expect((screen.getByLabelText('Категория') as HTMLSelectElement).value).toBe('cross_department');
    await user.click(within(note).getByRole('button', { name: /Применить/ }));
    expect((screen.getByLabelText('Категория') as HTMLSelectElement).value).toBe('it_support');
  });

  it('keeps the keyboard focus: on the button after a suggestion, on the category after applying it', async () => {
    const { user, description } = await openForm();
    openStep(2);
    await user.selectOptions(screen.getByLabelText('Категория'), 'cross_department');
    fireEvent.change(description, { target: { value: text } });
    const button = screen.getByRole('button', { name: 'Подсказать категорию' }) as HTMLButtonElement;
    let answer = () => {};
    suggestGate = new Promise<void>(resolve => { answer = resolve; });
    await user.click(button);
    // Браузер снимает фокус с кнопки, которая стала неактивной, поэтому на время запроса она остаётся доступной.
    expect(button.disabled).toBe(false);
    await user.click(button);
    answer();
    const note = await screen.findByRole('status', { name: 'Подсказка категории' });
    expect(requests.filter(item => item.path === '/complaints/suggest-category')).toHaveLength(1);
    expect(document.activeElement).toBe(button);
    await user.click(within(note).getByRole('button', { name: /Применить/ }));
    expect(document.activeElement).toBe(screen.getByLabelText('Категория'));
  });

  it('shows category names in the chosen language in the note and in similar requests', async () => {
    suggested = { id: 'it', name: 'ИТ и технологии' };
    const user = userEvent.setup();
    localStorage.setItem('employee-feedback.locale', 'en');
    render(<MemoryRouter initialEntries={['/submit']}><TestApp /></MemoryRouter>);
    const description = await screen.findByLabelText('Description');
    fireEvent.change(description, { target: { value: text } });
    const list = await screen.findByRole('list', { name: 'Similar requests' });
    expect(list.textContent).toContain('Cross-department collaboration');
    expect(list.textContent).not.toContain('Межотдельное');
    openStep(2);
    await user.selectOptions(screen.getByLabelText('Category'), 'cross_department');
    await user.click(screen.getByRole('button', { name: 'Suggest a category' }));
    const note = await screen.findByRole('status', { name: 'Category hint' });
    expect(note.textContent).toContain('«Cross-department collaboration»');
    expect(note.querySelector('strong')?.textContent).toBe('IT and technology');
    expect(within(note).getByRole('button').textContent).toMatch(/IT and technology$/);
  });

  it('says so when there is no suggestion and keeps the category empty', async () => {
    mode.suggest = 'none';
    const { user, description } = await openForm();
    fireEvent.change(description, { target: { value: text } });
    openStep(2);
    await user.click(screen.getByRole('button', { name: 'Подсказать категорию' }));
    expect((await screen.findByRole('status', { name: 'Подсказка категории' })).textContent).toMatch(/не нашлось/);
    expect((screen.getByLabelText('Категория') as HTMLSelectElement).value).toBe('');
  });
});

describe('#128 errors never block submission', () => {
  for (const failure of ['server', 'network'] as const) {
    it(`${failure} failure of both helpers: form still submits`, async () => {
      mode.similar = failure; mode.suggest = failure;
      const { user, description } = await openForm();
      vi.useFakeTimers();
      fireEvent.change(description, { target: { value: text } });
      await act(async () => { await vi.advanceTimersByTimeAsync(500); });
      vi.useRealTimers();
      openStep(2);
      await user.click(screen.getByRole('button', { name: 'Подсказать категорию' }));
      expect((await screen.findByRole('status', { name: 'Подсказка категории' })).textContent).toMatch(/недоступна/);
      await waitFor(() => expect(similarCalls().length).toBeGreaterThan(0));
      expect(screen.queryByRole('list', { name: 'Похожие обращения' })).toBeNull();
      await user.selectOptions(screen.getByLabelText('Категория'), 'it_support');
      openStep(3);
      const submit = screen.getByRole('button', { name: 'Отправить обращение' }) as HTMLButtonElement;
      expect(submit.disabled).toBe(false);
      await user.click(submit);
      expect(await screen.findByText('A-100')).toBeTruthy();
      expect(created).toHaveLength(1);
    });
  }

  it('429 on helpers shows a wait message but leaves the submit button enabled', async () => {
    mode.similar = 'rate'; mode.suggest = 'rate';
    const { user, description } = await openForm();
    fireEvent.change(description, { target: { value: text } });
    openStep(2);
    await user.click(screen.getByRole('button', { name: 'Подсказать категорию' }));
    expect((await screen.findByRole('status', { name: 'Подсказка категории' })).textContent).toMatch(/Слишком много запросов/);
    const suggest = screen.getByRole('button', { name: 'Подсказать категорию' }) as HTMLButtonElement;
    expect(suggest.disabled).toBe(false);
    expect(suggest.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(suggest);
    const sent = requests.length;
    await user.click(suggest);
    expect(requests.filter(item => item.path === '/complaints/suggest-category')).toHaveLength(1);
    expect(requests.length).toBe(sent);
    openStep(3);
    expect((screen.getByRole('button', { name: 'Отправить обращение' }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('порядок формы', () => {
  it('«Подсказать категорию» стоит после описания, по которому подсказывает, а об анонимности сказано до формы', async () => {
    const { description } = await openForm();
    openStep(2);
    const suggest = screen.getByRole('button', { name: 'Подсказать категорию' });
    expect(description.compareDocumentPosition(suggest) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const anonymity = screen.getByText(/Имя можно скрыть/);
    expect(anonymity.compareDocumentPosition(description) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
