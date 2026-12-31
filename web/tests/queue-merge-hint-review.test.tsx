import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueueMergeHint, SIMILAR_QUERY_MAX } from '../src/features/sharedProblems';
import { ApiError } from '../src/api/client';
import type { Complaint } from '../src/features/complaint';

// #363, замечания ревью PR 455: длинный текст, ошибка одного поиска, фильтры очереди, устаревшие кандидаты, 409.
const session = vi.hoisted(() => ({ api: { GET: vi.fn(), POST: vi.fn() }, role: 'manager' }));
vi.mock('../src/app/session', () => ({ useSession: () => session }));

const item = (n: number, extra: Record<string, unknown> = {}) => ({ id: `complaint-${n}`, number: `A-00${n}`, categoryId: 'documents', description: `Инструкция ${n}`, status: 'new', ...extra }) as Complaint;
const match = (n: number) => ({ id: `complaint-${n}`, number: `A-00${n}`, categoryId: 'documents', categoryName: 'Документооборот', status: 'new', score: 0.6 });
const similarTexts = () => session.api.POST.mock.calls.filter(call => call[0] === '/complaints/similar').map(call => call[1].body.text as string);
let similar: (text: string) => Promise<unknown>;
beforeEach(() => {
  session.api.GET.mockReset(); session.api.POST.mockReset();
  similar = async () => ({ data: { items: [match(2), match(3)] } });
  session.api.GET.mockResolvedValue({ data: { items: [] } });
  session.api.POST.mockImplementation((path: string, options: { body: { text: string } }) =>
    path === '/complaints/similar' ? similar(options.body.text) : Promise.resolve({ data: { id: 'problem-1' } }));
});
afterEach(cleanup);

function Where() {
  const location = useLocation();
  return <output data-testid="where">{JSON.stringify(location.state)}</output>;
}
const view = (items: Complaint[]) => <MemoryRouter>
  <QueueMergeHint items={items} categoryName={() => 'Документооборот'} onUpdated={vi.fn()} linkState={{ queueSearch: 'status=new' }} /><Where />
</MemoryRouter>;
const hint = () => screen.findByRole('region', { name: 'Похожие обращения в очереди' });
const openForm = async (user: ReturnType<typeof userEvent.setup>) => user.click(within(await hint()).getByText('Объединить с похожими в общую проблему'));

describe('#363 подсказка объединения: замечания ревью', () => {
  it('в запрос поиска уходит не весь длинный текст', async () => {
    render(view([item(1, { description: 'ж'.repeat(5000) })]));
    await hint();
    expect(SIMILAR_QUERY_MAX).toBe(1500);
    expect(similarTexts()[0]).toHaveLength(SIMILAR_QUERY_MAX);
  });

  it('ошибка поиска по одному обращению не останавливает остальные', async () => {
    similar = async text => { if (text === 'Инструкция 1') throw new ApiError(431, 'HTTP_ERROR', 'x'); return { data: { items: [match(3)] } }; };
    render(view([item(1), item(2), item(3)]));
    expect(within(await hint()).getByRole('link', { name: 'A-002' })).toBeTruthy();
  });

  it('ссылки подсказки несут фильтры очереди', async () => {
    const user = userEvent.setup();
    render(view([item(1), item(2), item(3)]));
    await user.click(within(await hint()).getByRole('link', { name: 'A-002' }));
    expect(screen.getByTestId('where').textContent).toBe('{"queueSearch":"status=new"}');
  });

  it('закрытые и уже объединённые кандидаты убираются по текущему списку', async () => {
    const user = userEvent.setup();
    const { rerender } = render(view([item(1), item(2), item(3)]));
    await openForm(user);
    expect(screen.getAllByRole('checkbox')).toHaveLength(2);
    rerender(view([item(1), item(2, { status: 'closed' }), item(3)]));
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    expect(within(await hint()).queryByRole('link', { name: 'A-002' })).toBeNull();
    similar = async () => ({ data: { items: [] } });
    rerender(view([item(1), item(2, { status: 'closed' }), item(3, { problem: { id: 'problem-1' } })]));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Похожие обращения в очереди' })).toBeNull());
  });

  it('после 409 кандидаты ищутся заново, сообщение об ошибке остаётся', async () => {
    const user = userEvent.setup();
    session.api.POST.mockImplementation((path: string, options: { body: { text: string } }) => path === '/complaints/similar' ? similar(options.body.text)
      : Promise.reject(new ApiError(409, 'INVALID_TRANSITION', 'Обращение A-002 уже входит в общую проблему.')));
    render(view([item(1), item(2), item(3)]));
    await openForm(user);
    similar = async () => ({ data: { items: [match(3)] } });
    await user.click(screen.getAllByRole('checkbox')[0]!);
    await user.click(screen.getByRole('button', { name: 'Объединить' }));
    await waitFor(() => expect(screen.getAllByRole('checkbox')).toHaveLength(1));
    expect(screen.getByRole('alert').textContent).toContain('A-002');
  });
});
