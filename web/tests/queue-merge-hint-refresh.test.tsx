import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueueMergeHint } from '../src/features/sharedProblems';
import type { Complaint } from '../src/features/complaint';

// #363: очередь обновляется опросом; подсказка не должна стирать то, что руководитель уже отметил.
const session = vi.hoisted(() => ({ api: { GET: vi.fn(), POST: vi.fn() }, role: 'manager' }));
vi.mock('../src/app/session', () => ({ useSession: () => session }));
afterEach(cleanup);

const item = (n: number) => ({ id: `complaint-${n}`, number: `A-00${n}`, categoryId: 'documents', description: `Инструкция ${n}`, status: 'new' }) as Complaint;

it('новое обращение в очереди не сбрасывает отмеченное', async () => {
  session.api.GET.mockImplementation(async (path: string) => path === '/problems' ? { data: { items: [] } }
    : { data: { items: [{ id: 'complaint-2', number: 'A-002', categoryId: 'documents', categoryName: 'Документооборот', status: 'new', score: 0.6 }] } });
  const user = userEvent.setup();
  const view = (items: Complaint[]) => <MemoryRouter><QueueMergeHint items={items} categoryName={() => 'Документооборот'} onUpdated={vi.fn()} /></MemoryRouter>;
  const { rerender } = render(view([item(1), item(2)]));
  await user.click(await screen.findByText('Объединить с похожими в общую проблему'));
  await user.click(screen.getByRole('checkbox'));
  rerender(view([item(3), item(1), item(2)]));
  await new Promise(resolve => setTimeout(resolve, 50));
  expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(true);
  // Обращение, вокруг которого собрана группа, ушло из очереди — подсказка убирается.
  session.api.GET.mockResolvedValue({ data: { items: [] } });
  rerender(view([item(3)]));
  expect(screen.queryByRole('region', { name: 'Похожие обращения в очереди' })).toBeNull();
});
