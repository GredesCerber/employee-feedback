// #451: the key screens render fully in English and in Russian.
// Only interface text is checked: strings that come from the (Russian) contract fixture are user data and are ignored.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Root from '../src/app/Root';
import { LOCALE_STORAGE_KEY } from '../src/i18n/locale';
import { writeAuthSession } from '../src/api/client';
import { people, roleSession } from './testApp';
import type { Role } from '../src/app/session';
import type { Complaint } from '../src/features/complaint';

const contractPath = existsSync(resolve('contracts/api.yaml')) ? resolve('contracts/api.yaml') : resolve('../contracts/api.yaml');
const contract = JSON.parse(readFileSync(contractPath, 'utf8'));
const example: Complaint = contract.paths['/complaints'].post.responses['201'].content['application/json'].examples.routed.value;
const reference = contract.components.schemas.ReferenceData.examples[0];

/** Every string in the fixtures: data, not interface text. */
function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings);
  return [];
}
const data = [...new Set([...strings(example), ...strings(reference), ...strings(people)])].filter(text => text.length > 1).sort((a, b) => b.length - a.length);

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000');
  vi.stubGlobal('fetch', vi.fn(async (request: Request) => {
    const url = new URL(request.url);
    if (url.pathname === '/reference-data') return Response.json(reference);
    if (url.pathname === '/complaints') return Response.json({ items: [example], total: 1, limit: 20, offset: 0, page: 1, pageSize: 20 });
    if (url.pathname === `/complaints/${example.id}`) return Response.json(example);
    return Response.json({ items: [], total: 0, page: 1, pageSize: 20, unread: 0 });
  }));
});
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

function open(path: string, role: Role | null, locale: 'en' | 'ru') {
  localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  if (role) writeAuthSession(roleSession(role));
  return render(<MemoryRouter initialEntries={[path]}><Root /></MemoryRouter>);
}

/** Interface text (text nodes, aria-label, placeholder, title) with fixture data removed. */
function interfaceText(): string[] {
  const texts: string[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) texts.push(walker.currentNode.textContent ?? '');
  for (const element of document.body.querySelectorAll('[aria-label], [placeholder], [title]')) {
    for (const name of ['aria-label', 'placeholder', 'title']) texts.push(element.getAttribute(name) ?? '');
  }
  return texts.map(text => data.reduce((rest, value) => rest.split(value).join(' '), text).trim()).filter(Boolean);
}
const cyrillic = /[А-Яа-яЁё]/;
// The language switcher names each language in that language.
const languageNames = new Set(['Русский', 'Қазақша', 'RU · Русский', 'KK · Қазақша', 'Language / Язык / Тіл']);

const screens = [
  { name: 'sign-in', path: '/', user: null, en: 'Sign in', ru: 'Вход в систему' },
  { name: 'my requests', path: '/my', user: 'employee', en: 'My requests', ru: 'Мои обращения' },
  { name: 'submit', path: '/submit', user: 'employee', en: 'New request', ru: 'Новое обращение' },
  { name: 'request card', path: `/my/${example.id}`, user: 'employee', en: `Request ${example.number}`, ru: `Обращение ${example.number}` },
  { name: 'queue', path: '/queue', user: 'manager', en: 'Request queue', ru: 'Очередь обращений' },
  { name: 'manager card', path: `/queue/${example.id}`, user: 'manager', en: `Request ${example.number}`, ru: `Обращение ${example.number}` },
] as const;

describe('#451 key screens in English and Russian', () => {
  it.each(screens)('$name has no Russian interface text in English', async screenCase => {
    open(screenCase.path, screenCase.user, 'en');
    await screen.findByRole('heading', { level: 1, name: screenCase.en });
    await new Promise(done => setTimeout(done, 50));
    expect(document.documentElement.lang).toBe('en');
    expect(interfaceText().filter(text => cyrillic.test(text) && !languageNames.has(text))).toEqual([]);
  });

  it.each(screens)('$name renders in Russian', async screenCase => {
    open(screenCase.path, screenCase.user, 'ru');
    await screen.findByRole('heading', { level: 1, name: screenCase.ru });
    expect(document.documentElement.lang).toBe('ru');
  });
});
