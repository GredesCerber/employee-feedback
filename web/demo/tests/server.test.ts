import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { Role } from '../../src/app/session';
import { demoFetch } from '../app/network';
import { DemoStorage, STORAGE_PREFIX } from '../app/storage';
import { createDemoServer, type DemoServer } from '../server/server';
import type { SeedLanguage } from '../server/state';

let storage: DemoStorage;
let language: SeedLanguage;
let server: DemoServer;
beforeEach(() => {
  localStorage.clear();
  storage = new DemoStorage(localStorage);
  language = 'ru';
  server = createDemoServer(storage, () => language);
});

async function as(role: Role, target = server) {
  const { token } = (await target.account(role))!;
  return async (method: string, path: string, body?: unknown) => {
    const response = await target.handle(new Request(`http://demo.test/api${path}`, { method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }));
    return { status: response.status, body: await response.json() };
  };
}
const request = { type: 'problem', categoryId: 'it', description: 'Отчёт за месяц приходится собирать вручную.' };

describe('путь обращения', () => {
  test('подача, работа, решение; автор видит итог и получает уведомление', async () => {
    const employee = await as('employee'), manager = await as('manager'), admin = await as('admin');
    const before = (await admin('GET', '/summary')).body.total;
    const created = await employee('POST', '/complaints', request);
    expect(created).toMatchObject({ status: 201, body: { number: 'A-021', status: 'new' } });
    const card = `/complaints/${created.body.id}`;
    for (const status of ['in_review', 'in_progress']) expect(await manager('PATCH', `${card}/status`, { status })).toMatchObject({ status: 200, body: { status } });
    expect((await manager('POST', `${card}/decision`, { outcome: 'implemented', explanation: 'Отчёт собирается сам.' })).status).toBe(201);
    expect((await employee('GET', card)).body).toMatchObject({ status: 'implemented', decision: { explanation: 'Отчёт собирается сам.' } });
    expect((await employee('GET', '/notifications')).body.items.map((item: { kind: string; complaintNumber: string }) => `${item.complaintNumber} ${item.kind}`)).toContain('A-021 decision_recorded');
    expect((await admin('GET', '/summary')).body.total).toBe(before + 1);
    expect((await admin('GET', '/admin/audit')).body.items.map((item: { action: string }) => item.action)).toContain('Зафиксировал решение');
  });

  test('выгрузка CSV отвечает файлом, а не обращением с номером export', async () => {
    const { token } = (await server.account('manager'))!;
    const response = await server.handle(new Request('http://demo.test/api/complaints/export', { headers: { Authorization: `Bearer ${token}` } }));
    expect(response.headers.get('content-type')).toContain('text/csv');
    expect(await response.text()).toContain('A-001');
  });
});

describe('правила доступа те же, что в программе', () => {
  test('без выбранной роли — 401, чужая роль — 403, чужое обращение — 404', async () => {
    expect((await server.handle(new Request('http://demo.test/api/complaints'))).status).toBe(401);
    const employee = await as('employee');
    const mine = (await employee('GET', '/complaints')).body.items[0].id;
    expect((await employee('PATCH', `/complaints/${mine}/status`, { status: 'in_review' })).status).toBe(403);
    expect((await employee('GET', '/summary')).status).toBe(403);
    expect((await employee('GET', '/complaints/complaint-5')).status).toBe(404);
    expect((await (await as('admin'))('PATCH', `/complaints/${mine}/status`, { status: 'in_review' })).status).toBe(403);
  });

  test('поля проверяются по контракту, переходы статусов — по правилам', async () => {
    expect((await (await as('employee'))('POST', '/complaints', { ...request, description: '' })).status).toBe(422);
    expect((await (await as('manager'))('PATCH', '/complaints/complaint-4/status', { status: 'in_progress' })).status).toBe(409);
  });

  test('пароль не подходит никогда и не сохраняется', async () => {
    await (await as('admin'))('POST', '/admin/users', { name: 'Новый сотрудник', role: 'employee', departmentId: 'procurement', password: 'very-secret-1' });
    const response = await server.handle(new Request('http://demo.test/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ login: 'Новый сотрудник', password: 'very-secret-1' }) }));
    expect(response.status).toBe(401);
    expect(storage.getItem('data')).not.toContain('very-secret-1');
  });
});

describe('данные в браузере', () => {
  test('сохраняются между открытиями страницы и видны в другой вкладке', async () => {
    const other = createDemoServer(storage, () => language);
    const otherManager = await as('manager', other);
    expect((await otherManager('GET', '/complaints')).body.total).toBe(20);
    await (await as('employee'))('POST', '/complaints', request);
    expect((await otherManager('GET', '/complaints')).body.total).toBe(21);
    expect((await (await as('manager', createDemoServer(storage, () => language)))('GET', '/complaints')).body.total).toBe(21);
  });

  test('сброс возвращает исходные обращения', async () => {
    const employee = await as('employee');
    await employee('POST', '/complaints', request);
    await server.reset();
    expect((await (await as('manager'))('GET', '/complaints')).body.total).toBe(20);
  });

  test('повреждённая запись не ломает демо', async () => {
    storage.setItem('data', '{"version":1,"complaints":');
    expect((await (await as('manager'))('GET', '/complaints')).body.total).toBe(20);
  });

  test('переполненное хранилище: изменения действуют до перезагрузки', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    const employee = await as('employee');
    expect((await employee('POST', '/complaints', request)).status).toBe(201);
    expect((await (await as('manager'))('GET', '/complaints')).body.total).toBe(21);
  });

  test('язык меняет только нетронутые данные', async () => {
    const first = async () => (await (await as('employee'))('GET', '/complaints')).body.items[0].description as string;
    expect(await first()).toMatch(/[а-я]/);
    language = 'en';
    expect(await server.followLanguage()).toBe(true);
    expect(await first()).not.toMatch(/[а-яё]/i);
    await (await as('employee'))('POST', '/complaints', request);
    language = 'ru';
    expect(await server.followLanguage()).toBe(false);
    // После перезагрузки страницы — то же самое.
    expect(await createDemoServer(storage, () => language).followLanguage()).toBe(false);
    expect((await (await as('manager'))('GET', '/complaints')).body.total).toBe(21);
  });

  test('ключи демо не смешиваются с ключами других проектов на том же домене', () => {
    localStorage.setItem('theme', 'dark');
    expect(storage.getItem('theme')).toBeNull();
    storage.setItem('theme', 'light'); storage.setItem('draft', 'x');
    storage.clearExcept(['theme']);
    expect(Object.keys(localStorage).sort()).toEqual([`${STORAGE_PREFIX}theme`, 'theme'].sort());
    expect(localStorage.getItem('theme')).toBe('dark');
  });
});

describe('ничего не уходит наружу', () => {
  test('подсказки отвечают по правилам, перевод — заранее готовый и подписан', async () => {
    const network = vi.spyOn(globalThis, 'fetch');
    const employee = await as('employee');
    expect((await employee('POST', '/complaints/suggest-category', { text: 'Не работает принтер и компьютер, нужна помощь ИТ' })).body.source).not.toBe('llm');
    expect((await employee('POST', '/complaints/complaint-1/advice')).body.source).toBe('rules');
    const translate = (path: string, targetLocale: string) => employee('POST', `${path}/translations`, { field: 'description', targetLocale });
    expect((await translate('/complaints/complaint-1', 'en')).body.translatedText).toMatch(/^Equipment purchase requests[\s\S]+Demo: this translation was prepared in advance/);
    expect((await translate('/complaints/complaint-1', 'kk')).body.translatedText).toContain('Демо: бұл аударма алдын ала дайындалған');
    const own = await employee('POST', '/complaints', request);
    expect((await translate(`/complaints/${own.body.id}`, 'en')).status).toBe(503);
    expect(network).not.toHaveBeenCalled();
  });

  test('любой адрес, кроме API демо, закрыт', async () => {
    const handle = vi.fn(async () => new Response('{}'));
    const fetcher = demoFetch({ handle });
    for (const address of ['https://api.anthropic.com/v1/messages', 'https://tile.openstreetmap.org/1/1/1.png', `${location.origin}/other`]) {
      await expect(fetcher(address)).rejects.toThrow(/no outside requests/);
    }
    expect(handle).not.toHaveBeenCalled();
    await fetcher(`${location.origin}/api/complaints`);
    expect(handle).toHaveBeenCalledOnce();
  });
});
