import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { TestApp } from './testApp';

// #445: на странице «Мои обращения» список обращений идёт раньше блока «Предложить идею».
beforeEach(() => {
  sessionStorage.clear(); localStorage.clear();
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000');
  vi.stubGlobal('fetch', vi.fn(async (request: Request) => {
    const path = new URL(request.url).pathname;
    if (path === '/reference-data') return Response.json({ categories: [{ id: 'it', name: 'Интеграции и IT', dueInDays: 7, assigneeId: null }], departments: [], assignees: [] });
    if (path === '/complaints') {
      return Response.json({ items: [{ id: 'c-1', number: 'MT-0001', type: 'problem', status: 'new', description: 'Текст обращения', anonymous: false, createdAt: '2026-01-10T10:00:00Z', dueAt: '2026-01-17T10:00:00Z', overdue: false, nextAction: 'Ответственный рассмотрит обращение.' }], total: 1, limit: 20, offset: 0 });
    }
    return Response.json({ items: [] });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); sessionStorage.clear(); });

describe('#445 порядок блоков на «Моих обращениях»', () => {
  it('список обращений и фильтры стоят перед формой «Предложить идею»', async () => {
    render(<MemoryRouter initialEntries={['/my']}><TestApp /></MemoryRouter>);
    const list = (await screen.findByText('MT-0001')).closest('ul')!;
    const filters = await screen.findByRole('search', { name: 'Поиск и фильтр обращений' });
    const idea = await screen.findByRole('region', { name: 'Предложить идею' });
    const before = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(before(filters, list)).toBe(true);
    expect(before(list, idea)).toBe(true);
  });
});
