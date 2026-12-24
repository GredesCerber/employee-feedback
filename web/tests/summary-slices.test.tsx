import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type { components } from '../src/api/client';
import { TestApp, signInAs } from './testApp';

// #130: срезы сводки по подразделениям и категориям, карточка просрочки.
type Summary = components['schemas']['Summary'];
const seeded: Summary = {
  total: 20,
  byType: [{ type: 'problem', count: 9 }, { type: 'suggestion', count: 10 }, { type: 'praise', count: 1 }],
  closedCount: 4, closedShare: 0.2, averageFirstResponseHours: 9.6, respondedCount: 5,
  recurringTopics: [{ categoryId: 'training', categoryName: 'Обучение', count: 2 }],
  generatedAt: '2026-11-10T10:00:00Z',
  byDepartment: [
    { departmentId: 'design', departmentName: 'Проектирование', count: 12, closedCount: 3, closedShare: 0.25 },
    { departmentId: 'procurement', departmentName: 'Закупки', count: 0, closedCount: 0, closedShare: 0 },
  ],
  avgResolutionHoursByCategory: [
    { categoryId: 'safety', categoryName: 'Охрана труда', closedCount: 2, averageResolutionHours: 30.5 },
    { categoryId: 'training', categoryName: 'Обучение', closedCount: 0, averageResolutionHours: null },
  ],
  overdueCount: 3,
};
let data: Summary;
let requests: Request[];
beforeEach(() => {
  data = structuredClone(seeded); requests = [];
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000');
  vi.stubGlobal('fetch', vi.fn(async (request: Request) => {
    requests.push(request.clone());
    const path = new URL(request.url).pathname;
    if (path === '/summary') return Response.json(data);
    return Response.json({ items: [], total: 0, limit: 20, offset: 0 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

async function openSummary() {
  const user = userEvent.setup();
  render(<MemoryRouter><TestApp /></MemoryRouter>);
  await signInAs('admin');
  await screen.findByRole('heading', { name: 'Сводка', level: 1 });
  return user;
}
const cells = (row: HTMLElement) => within(row).getAllByRole('cell').map(cell => (cell.textContent ?? '').replace(/\s/g, ''));

describe('#130 summary slices', () => {
  it('shows a table by department with count, closed and share, including zero rows', async () => {
    await openSummary();
    const table = await screen.findByRole('table', { name: 'Обращения по подразделениям' });
    expect(cells(within(table).getByRole('row', { name: /Проектирование/ }))).toEqual(['12', '3', '25%']);
    expect(cells(within(table).getByRole('row', { name: /Закупки/ }))).toEqual(['0', '0', '0%']);
  });

  it('shows resolution time by category with a dash when the value is null', async () => {
    await openSummary();
    const table = await screen.findByRole('table', { name: 'Время решения по категориям' });
    expect(cells(within(table).getByRole('row', { name: /Охрана труда/ }))).toEqual(['2', '30,5ч']);
    expect(cells(within(table).getByRole('row', { name: /Обучение/ }))).toEqual(['0', '—']);
  });

  it('shows the overdue count and queue guidance to the administrator', async () => {
    await openSummary();
    const card = await screen.findByRole('region', { name: 'Просрочено: 3' });
    expect(within(card).getByText('3')).toBeTruthy();
    expect(within(card).getByText('Срок прошёл, решения нет.')).toBeTruthy();
    expect(within(card).queryByRole('link')).toBeNull();
    expect(within(card).getByText('Очередь доступна руководителю')).toBeTruthy();
  });

  it('omits the new blocks when the API does not return the optional fields', async () => {
    data = { ...seeded, byDepartment: undefined, avgResolutionHoursByCategory: undefined, overdueCount: undefined };
    await openSummary();
    await screen.findByRole('region', { name: 'Всего обращений' });
    expect(screen.queryByRole('table', { name: 'Обращения по подразделениям' })).toBeNull();
    expect(screen.queryByRole('table', { name: 'Время решения по категориям' })).toBeNull();
    expect(screen.queryByText(/Просрочено:/)).toBeNull();
  });
});
