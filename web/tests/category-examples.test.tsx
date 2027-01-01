import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MemoryRouter } from 'react-router-dom';
import translations from '../src/i18n/translations.json';
import { CATEGORY_EXAMPLES, CATEGORY_MORE_EXAMPLES } from '../src/features/submitForm';
import { TestApp } from './testApp';
import { openStep } from './submitSteps';

// #314: в каждой карточке категории 2–3 примера, select остаётся запасным; главная сотрудника ведёт к карточкам.
const ids = Object.keys(CATEGORY_EXAMPLES);
const categories = ids.map(id => ({ id, name: `Категория ${id}`, dueInDays: 7, assigneeId: null }));
const examplesOf = (id: string) => [CATEGORY_EXAMPLES[id]!, ...(CATEGORY_MORE_EXAMPLES[id] ?? [])];
const scrolled = vi.fn();

beforeEach(() => {
  sessionStorage.clear(); localStorage.clear(); scrolled.mockReset();
  Element.prototype.scrollIntoView = scrolled;
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000');
  vi.stubGlobal('fetch', vi.fn(async (request: Request) => {
    const path = new URL(request.url).pathname;
    if (path === '/reference-data') return Response.json({ categories, departments: [], assignees: [] });
    if (path === '/complaints') return Response.json({ items: [], total: 0, limit: 20, offset: 0 });
    return Response.json({ items: [] });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView; });

const open = (entry: string) => render(<MemoryRouter initialEntries={[entry]}><TestApp /></MemoryRouter>);

describe('#314 примеры в карточках категорий', () => {
  it('у каждой категории 2–3 коротких разных примера с переводами', () => {
    for (const id of ids) {
      const list = examplesOf(id);
      expect(list.length, id).toBeGreaterThanOrEqual(2);
      expect(list.length, id).toBeLessThanOrEqual(3);
      expect(new Set(list).size, id).toBe(list.length);
      for (const example of list) {
        expect(example.length, example).toBeLessThanOrEqual(70);
        expect((translations.en as Record<string, string>)[example], example).toBeTruthy();
        expect((translations.kk as Record<string, string>)[example], example).toBeTruthy();
      }
    }
  });

  it('карточка показывает все примеры, список «Категория» остаётся', async () => {
    open('/submit');
    await screen.findByLabelText('Описание');
    openStep(2);
    const group = await screen.findByRole('group', { name: 'На что похожа ситуация?' });
    for (const example of examplesOf(ids[0]!)) expect(within(group).getByText(example)).toBeTruthy();
    expect(await screen.findByLabelText('Категория')).toBeTruthy();
  });

  it('на телефоне примеры не скрываются стилями', () => {
    const css = readFileSync(resolve(__dirname, '../src/features/submitForm.css'), 'utf8');
    expect(css).not.toMatch(/\.category-card-example[^{]*\{[^}]*display:\s*none/);
  });

  it('главная сотрудника ведёт к карточкам: ссылка открывает форму и прокручивает к ним', async () => {
    open('/my');
    const link = await screen.findByRole('link', { name: 'Не знаете категорию? Выберите по примерам' });
    expect(link.getAttribute('href')).toBe('/submit#category-cards');
    link.click();
    const group = await screen.findByRole('group', { name: 'На что похожа ситуация?' });
    await waitFor(() => expect(scrolled).toHaveBeenCalled());
    expect(group.id).toBe('category-cards');
    expect(document.activeElement).toBe(group);
  });

  it('обычное открытие формы не крадёт фокус и не прокручивает', async () => {
    open('/submit');
    await screen.findByLabelText('Описание');
    expect(document.activeElement).toBe(document.body);
    expect(scrolled).not.toHaveBeenCalled();
  });
});
