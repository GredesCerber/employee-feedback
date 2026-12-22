import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import App from '../src/App';
import { MERGE_HINT_MIN_SCORE } from '../src/features/sharedProblems';

// #363: очередь руководителя подсказывает объединить похожие открытые обращения; решение принимает человек.
const record = (n: number, extra: Record<string, unknown> = {}) => ({
  id: `complaint-${n}`, number: `A-00${n}`, type: 'problem', categoryId: 'documents', departmentId: 'procurement', description: `Не найти актуальную версию инструкции ${n}`,
  status: 'new', overdue: false, dueAt: '2026-11-08T09:00:00Z', createdAt: '2026-11-01T09:00:00Z', updatedAt: '2026-11-01T09:00:00Z',
  author: { id: 'employee-1', name: 'Сотрудник', role: 'employee', departmentId: 'procurement' }, assignee: null,
  routing: { queue: 'unassigned', reason: 'no_rule' }, nextAction: '', comments: [], history: [], attachments: [], decision: null, proposedSolution: null, firstResponseAt: null, ...extra,
});
const similar = (n: number, score: number, status = 'new') => ({ id: `complaint-${n}`, number: `A-00${n}`, categoryId: 'documents', categoryName: 'Документооборот', status, score });
const reference = { categories: [{ id: 'documents', name: 'Документооборот', dueInDays: 7, assigneeId: 'manager-1' }], departments: [], assignees: [] };

let items: ReturnType<typeof record>[];
let matches: ReturnType<typeof similar>[];
let problems: unknown[];
let posts: unknown[];
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); localStorage.setItem('demo-session', 'manager-1');
  items = [record(1), record(2), record(3)];
  matches = [similar(1, 1), similar(2, 0.6), similar(3, 0.5)];
  problems = []; posts = [];
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000');
  vi.stubGlobal('fetch', vi.fn(async (request: Request) => {
    const url = new URL(request.url);
    if (url.pathname === '/reference-data') return Response.json(reference);
    if (url.pathname === '/complaints/similar') return Response.json({ items: matches });
    if (url.pathname === '/problems') {
      if (request.method === 'POST') {
        posts.push(await request.json());
        items = items.map(item => ({ ...item, problem: { id: 'problem-1', title: 'x', plan: null, createdAt: item.createdAt } }));
        return Response.json({ id: 'problem-1' }, { status: 201 });
      }
      return Response.json({ items: problems, total: problems.length });
    }
    if (url.pathname === '/complaints') return Response.json({ items, total: items.length, limit: 20, offset: 0 });
    return Response.json({ items: [] });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const open = () => render(<MemoryRouter initialEntries={["/queue"]}><App initialUserId="manager-1" /></MemoryRouter>);
const hintName = 'Похожие обращения в очереди';
const queueShown = () => screen.findByRole('link', { name: 'A-001' });
const settled = () => new Promise(resolve => setTimeout(resolve, 100));

describe('#363 подсказка объединения в очереди', () => {
  it('Given несколько похожих открытых обращений, очередь предлагает объединить и ничего не объединяет сама', async () => {
    open();
    const hint = await screen.findByRole('region', { name: hintName });
    for (const number of ['A-001', 'A-002', 'A-003']) expect(within(hint).getByRole('link', { name: number })).toBeTruthy();
    expect(hint.textContent).toContain('решение принимаете вы');
    expect(posts).toEqual([]);
  });

  it('объединяет только отмеченные человеком обращения', async () => {
    const user = userEvent.setup();
    open();
    const hint = await screen.findByRole('region', { name: hintName });
    // Контейнер статуса есть заранее: скринридер объявит текст, который в нём появится.
    const status = document.querySelector('.queue-merged')!;
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.textContent).toBe('');
    await user.click(within(hint).getByText('Объединить с похожими в общую проблему'));
    const boxes = await within(hint).findAllByRole('checkbox');
    expect(boxes).toHaveLength(2);
    expect(boxes.every(box => !(box as HTMLInputElement).checked)).toBe(true);
    await user.click(boxes[0]!);
    await user.click(within(hint).getByRole('button', { name: 'Объединить' }));
    await waitFor(() => expect(posts).toEqual([{ title: 'Документооборот', complaintIds: ['complaint-1', 'complaint-2'] }]));
    await waitFor(() => expect(status.textContent).toBe('Обращения объединены в общую проблему.'));
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
    await waitFor(() => expect(screen.queryByRole('region', { name: hintName })).toBeNull());
  });

  it('нет подсказки при слабом сходстве', async () => {
    matches = [1, 2, 3].map(n => similar(n, MERGE_HINT_MIN_SCORE - 0.01));
    open();
    await queueShown(); await settled();
    expect(screen.queryByRole('region', { name: hintName })).toBeNull();
  });

  it('не предлагает завершённые и уже объединённые обращения', async () => {
    matches = [similar(2, 0.6, 'closed'), similar(3, 0.6)];
    items = [record(1), record(2, { status: 'closed' })];
    problems = [{ id: 'problem-1', title: 'x', plan: null, createdAt: '2026-11-01T09:00:00Z', status: 'open', complaints: [{ id: 'complaint-3', number: 'A-003', status: 'new', categoryId: 'documents' }] }];
    open();
    await queueShown(); await settled();
    expect(screen.queryByRole('region', { name: hintName })).toBeNull();
  });
});
