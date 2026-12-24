// #147: опрос очереди раз в 10 с.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type { Role } from '../src/app/session';
import type { Complaint } from '../src/features/complaint';
import { TestApp, signInAs } from './testApp';

const contractPath = existsSync(resolve('contracts/api.yaml')) ? resolve('contracts/api.yaml') : resolve('../contracts/api.yaml');
const contract = JSON.parse(readFileSync(contractPath, 'utf8'));
const example: Complaint = contract.paths['/complaints'].post.responses['201'].content['application/json'].examples.routed.value;
const reference = contract.components.schemas.ReferenceData.examples[0];
const make = (id: string, number: string): Complaint => ({ ...structuredClone(example), id, number });

let all: Complaint[];
let requests: URL[];

beforeEach(() => {
  requests = [];
  all = [make('c-old', 'A-501'), make('c-real', 'A-502')];
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000');
  vi.stubGlobal('fetch', vi.fn(async (request: Request) => {
    const url = new URL(request.url);
    requests.push(url);
    if (url.pathname === '/reference-data') return Response.json(reference);
    if (url.pathname === '/notifications') return Response.json({ items: [], unreadCount: 0, generatedAt: '2026-11-11T00:00:00.000Z' });
    if (url.pathname === '/complaints') {
      return Response.json({ items: all, total: all.length, limit: 20, offset: 0 });
    }
    return Response.json({});
  }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const tick = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
async function openAs(role: Role, entry: string) {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  render(<MemoryRouter initialEntries={[entry]}><TestApp /></MemoryRouter>);
  await signInAs(role);
  return user;
}
const listQueries = () => requests.filter(url => url.pathname === '/complaints' && url.searchParams.get('limit') === '20');

describe('#147 опрос очереди', () => {
  it('раз в 10 с подтягивает новые обращения без индикатора загрузки и без потери ввода', async () => {
    const user = await openAs('manager', '/queue');
    await screen.findByRole('link', { name: 'A-501' });
    const input = screen.getByLabelText('Поиск по номеру или тексту') as HTMLInputElement;
    await user.click(input);
    await user.type(input, 'ab');
    const before = listQueries().length;
    all = [make('c-new', 'A-777'), ...all];
    await tick(9_000);
    expect(listQueries().length).toBe(before);
    await tick(1_000);
    expect(listQueries().length).toBeGreaterThan(before);
    expect(screen.getByRole('link', { name: 'A-777' })).toBeTruthy();
    expect(screen.queryByText('Загрузка очереди…')).toBeNull();
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('ab');
  });
});
