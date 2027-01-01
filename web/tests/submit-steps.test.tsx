import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { readDraft } from '../src/features/submitDraft';
import { TestApp } from './testApp';
import { openStep } from './submitSteps';

// Форма подачи по шагам: виден один шаг, введённое и место в форме не теряются.
let submitted: unknown[];
beforeEach(() => {
  sessionStorage.clear(); localStorage.clear(); submitted = [];
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000');
  vi.stubGlobal('fetch', vi.fn(async (request: Request) => {
    const path = new URL(request.url).pathname;
    if (path === '/reference-data') return Response.json({ categories: [{ id: 'it', name: 'Интеграции и IT', dueInDays: 7, assigneeId: null }], departments: [], assignees: [] });
    if (path === '/complaints' && request.method === 'POST') { submitted.push(await request.json()); return Response.json({ id: 'c-1', number: 'A-100', nextAction: '' }, { status: 201 }); }
    return Response.json({ items: [] });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); sessionStorage.clear(); });

async function open(path = '/submit') {
  const user = userEvent.setup();
  const view = render(<MemoryRouter initialEntries={[path]}><TestApp /></MemoryRouter>);
  const description = await screen.findByLabelText('Описание') as HTMLTextAreaElement;
  return { user, view, description };
}
const shown = () => [...document.querySelectorAll<HTMLElement>('fieldset.form-block')].filter(block => !block.hidden).map(block => block.querySelector('legend')!.textContent);
const next = () => screen.getByRole('button', { name: 'Далее' });

describe('шаги формы подачи', () => {
  it('ведёт от описания к категории и отправке, фокус переходит на заголовок шага', async () => {
    const { user, description } = await open();
    expect(shown()).toEqual(['Что случилось']);
    expect(screen.queryByRole('button', { name: 'Отправить обращение' })).toBeNull();
    await user.type(description, 'Не открывается учётная система');
    await user.click(next());
    expect(shown()).toEqual(['Категория']);
    expect(document.activeElement?.textContent).toBe('Категория');
    await user.selectOptions(screen.getByLabelText('Категория'), 'it');
    await user.click(next());
    expect(shown()).toEqual(['Проверка и отправка']);
    const recap = document.querySelector('.submit-recap') as HTMLElement;
    expect(recap.textContent).toContain('Не открывается учётная система');
    expect(recap.textContent).toContain('Интеграции и IT');
    await user.click(screen.getByRole('button', { name: 'Отправить обращение' }));
    await screen.findByRole('heading', { name: 'Обращение зарегистрировано' });
    expect(submitted).toEqual([{ type: 'problem', categoryId: 'it', description: 'Не открывается учётная система' }]);
  });

  it('«Далее» не пускает с пустым обязательным полем и говорит только о своём шаге', async () => {
    const { user, description } = await open();
    await user.click(next());
    expect(shown()).toEqual(['Что случилось']);
    expect(document.activeElement).toBe(description);
    expect(screen.getByRole('alert').textContent).toBe('Опишите проблему или предложение.');
    expect(screen.queryByText('Выберите категорию.')).toBeNull();
  });

  it('при отправке открывает шаг с первой ошибкой и ставит фокус на поле', async () => {
    const { user, description } = await open();
    await user.type(description, 'Не открывается учётная система');
    openStep(3);
    await user.click(screen.getByRole('button', { name: 'Отправить обращение' }));
    expect(shown()).toEqual(['Категория']);
    expect(document.activeElement).toBe(screen.getByLabelText('Категория'));
    expect(submitted).toHaveLength(0);
  });

  it('сохраняет введённое и место в форме при переходах и после возвращения на страницу', async () => {
    const first = await open();
    await first.user.type(first.description, 'Черновик');
    openStep(3);
    await first.user.type(screen.getByLabelText(/Предлагаемое решение/), 'Решение');
    await first.user.click(screen.getByRole('button', { name: 'Назад' }));
    expect(shown()).toEqual(['Категория']);
    await first.user.selectOptions(screen.getByLabelText('Категория'), 'it');
    openStep(1);
    expect(first.description.value).toBe('Черновик');
    openStep(3);
    expect(readDraft('employee-1')).toMatchObject({ description: 'Черновик', solution: 'Решение', categoryId: 'it', step: 3 });
    first.view.unmount();

    const second = await open();
    expect(shown()).toEqual(['Проверка и отправка']);
    expect(second.description.value).toBe('Черновик');
    expect((screen.getByLabelText(/Предлагаемое решение/) as HTMLTextAreaElement).value).toBe('Решение');
    await second.user.click(screen.getByRole('button', { name: 'Изменить описание' }));
    expect(shown()).toEqual(['Что случилось']);
  });

  it('второе нажатие двойного щелчка по «Далее» не отправляет обращение', async () => {
    const { user, description } = await open();
    await user.type(description, 'Не открывается учётная система');
    openStep(2);
    await user.selectOptions(screen.getByLabelText('Категория'), 'it');
    await user.click(next());
    fireEvent.click(screen.getByRole('button', { name: 'Отправить обращение' }), { detail: 2 });
    expect(shown()).toEqual(['Проверка и отправка']);
    expect(submitted).toHaveLength(0);
  });

  it('отмечает текущий и заполненные шаги, ссылка на карточки открывает шаг категории', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    const { user, description } = await open('/submit#category-cards');
    expect(shown()).toEqual(['Категория']);
    openStep(1);
    await user.type(description, 'Текст');
    const steps = within(screen.getByRole('list', { name: 'Шаги формы' })).getAllByRole('button');
    expect(steps.map(step => step.getAttribute('aria-current'))).toEqual(['step', null, null]);
    expect(steps[0]!.textContent).toContain('заполнено');
    expect(steps[1]!.textContent).not.toContain('заполнено');
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  it('перезагрузка по ссылке на карточки возвращает на тот шаг, где человек остановился', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    const first = await open('/submit#category-cards');
    openStep(1);
    await first.user.type(first.description, 'Текст');
    first.view.unmount();
    const { description } = await open('/submit#category-cards');
    expect(description.value).toBe('Текст');
    expect(shown()).toEqual(['Что случилось']);
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  it('пауза после частых запросов не мешает ходить по шагам', async () => {
    const answer = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) => (input as Request).method === 'POST' && new URL((input as Request).url).pathname === '/complaints'
      ? Response.json({ code: 'RATE_LIMITED', message: 'slow' }, { status: 429, headers: { 'Retry-After': '30' } }) : answer(input, init));
    const { user, description } = await open();
    await user.type(description, 'Не открывается учётная система');
    openStep(2);
    await user.selectOptions(screen.getByLabelText('Категория'), 'it');
    await user.click(next());
    await user.click(screen.getByRole('button', { name: 'Отправить обращение' }));
    expect(await screen.findByText(/повторите через/)).toBeTruthy();
    openStep(2);
    await user.click(next());
    expect(shown()).toEqual(['Проверка и отправка']);
  });
});
