import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { CATEGORY_CARDS_COLLAPSED, CATEGORY_EXAMPLES } from '../src/features/submitForm';
import { TestApp } from './testApp';
import { openStep } from './submitSteps';

// #445: на форме подачи видны 6 карточек категорий, остальные раскрываются кнопкой; радиокнопки остаются в DOM.
const ids = Object.keys(CATEGORY_EXAMPLES);
const categories = ids.map(id => ({ id, name: `Категория ${id}`, dueInDays: 7, assigneeId: null }));

beforeEach(() => {
  sessionStorage.clear();
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000');
  vi.stubGlobal('fetch', vi.fn(async (request: Request) => {
    const path = new URL(request.url).pathname;
    if (path === '/reference-data') return Response.json({ categories, departments: [], assignees: [] });
    return Response.json({ items: [] });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); sessionStorage.clear(); });

async function openForm() {
  const user = userEvent.setup();
  render(<MemoryRouter initialEntries={['/submit']}><TestApp /></MemoryRouter>);
  await screen.findByLabelText('Описание');
  openStep(2);
  const group = await screen.findByRole('group', { name: 'На что похожа ситуация?' });
  return { user, group };
}
const cardOf = (radio: HTMLElement) => radio.closest('label') as HTMLElement;

describe('#445 карточки категорий свёрнуты', () => {
  it('показывает 6 карточек и кнопку «Показать все категории (N)», которая раскрывает и сворачивает остальные', async () => {
    const { user, group } = await openForm();
    const radios = within(group).getAllByRole('radio', { hidden: true });
    expect(radios).toHaveLength(ids.length);
    expect(within(group).getAllByRole('radio')).toHaveLength(CATEGORY_CARDS_COLLAPSED);
    const toggle = within(group).getByRole('button', { name: `Показать все категории (${ids.length})` });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    await user.click(toggle);
    expect(within(group).getAllByRole('radio')).toHaveLength(ids.length);
    await user.click(within(group).getByRole('button', { name: 'Свернуть' }));
    expect(within(group).getAllByRole('radio')).toHaveLength(CATEGORY_CARDS_COLLAPSED);
  });

  it('карточка скрытой категории становится видимой и отмеченной, когда её выбрали в списке', async () => {
    const { user, group } = await openForm();
    const lastId = ids[ids.length - 1]!;
    const hiddenRadio = () => within(group).getAllByRole('radio', { hidden: true }).find(radio => (radio as HTMLInputElement).value === lastId)!;
    expect(cardOf(hiddenRadio()).hidden).toBe(true);
    const select = await screen.findByLabelText('Категория');
    await within(select).findByRole('option', { name: `Категория ${lastId}` });
    await user.selectOptions(select, lastId);
    expect(cardOf(hiddenRadio()).hidden).toBe(false);
    expect((hiddenRadio() as HTMLInputElement).checked).toBe(true);
    expect(within(group).getAllByRole('radio')).toHaveLength(CATEGORY_CARDS_COLLAPSED + 1);
  });
});
