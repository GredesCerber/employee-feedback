import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ImpactPanel } from '../src/features/ImpactPanel';

// #368: у категорий видны стрелки и разница с прошлым периодом; без данных за прошлый период это сказано словами.
const session = vi.hoisted(() => ({ api: { GET: vi.fn(), POST: vi.fn() }, role: 'manager' }));
vi.mock('../src/app/session', () => ({ useSession: () => session }));

const period = (total: number) => ({ total, reachEmployees: 2, employeesTotal: 5, reviewedCount: 1, reviewedShare: 0.5, implementedCount: 1, feedbackCount: 0, solvedCount: 0, solvedShare: null, understoodShare: null });
const answer = (previousTotal: number, categories: { categoryId: string; categoryName: string; current: number; previous: number }[]) =>
  session.api.GET.mockResolvedValue({ data: { generatedAt: '2026-11-12T10:00:00Z', days: 7, current: period(12), previous: period(previousTotal), categories } });
const category = (categoryId: string, categoryName: string, current: number, previous: number) => ({ categoryId, categoryName, current, previous });
const open = async () => {
  render(<MemoryRouter><ImpactPanel /></MemoryRouter>);
  return screen.findByRole('table', { name: 'Изменения по категориям' });
};
const row = (table: HTMLElement, name: string) => within(table).getByRole('rowheader', { name }).closest('tr') as HTMLElement;

beforeEach(() => { session.api.GET.mockReset(); });
afterEach(cleanup);

describe('#368 изменения категорий к прошлому периоду', () => {
  it('Given два периода, у каждой категории есть стрелка, разница и текст для скринридера', async () => {
    answer(9, [category('documents', 'Документооборот', 5, 1), category('it', 'Интеграции и IT', 2, 4),
      category('training', 'Обучение', 3, 3), category('results', 'Результаты работы', 2, 1)]);
    const table = await open();
    // Порядок колонок тот же, что в таблице показателей: сначала «Сейчас», потом «Было».
    const headers = (name: string) => within(screen.getByRole('table', { name })).getAllByRole('columnheader').map(cell => cell.textContent);
    expect(headers('Изменения по категориям').slice(1)).toEqual(headers('Эффект пилота').slice(1));
    const up = row(table, 'Документооборот');
    expect(up.textContent).toContain('▲');
    expect(up.textContent).toContain('+4');
    expect(up.textContent).toContain('стало больше на 4');
    const down = row(table, 'Интеграции и IT');
    expect(down.textContent).toContain('▼');
    expect(down.textContent).toContain('−2');
    expect(down.textContent).toContain('стало меньше на 2');
    expect(row(table, 'Обучение').textContent).toContain('без изменений');
    // Все категории из ответа, а не только три самых изменившихся.
    expect(row(table, 'Результаты работы').textContent).toContain('+1');
    // Стрелка — украшение: смысл передан текстом и знаком, не цветом.
    expect(within(up).getByText('▲').getAttribute('aria-hidden')).toBe('true');
    expect(screen.queryByText('нет данных для сравнения')).toBeNull();
  });

  it('Given нет данных за прошлый период, показано «нет данных для сравнения» без стрелок и разницы', async () => {
    answer(0, [category('documents', 'Документооборот', 5, 0)]);
    render(<MemoryRouter><ImpactPanel /></MemoryRouter>);
    expect((await screen.findAllByText('нет данных для сравнения')).length).toBeGreaterThan(0);
    const panel = screen.getByRole('region', { name: 'Эффект пилота' });
    expect(panel.textContent).not.toMatch(/[▲▼]/);
    expect(panel.textContent).not.toContain('+5');
    expect(panel.textContent).not.toContain('+12');
  });
});
