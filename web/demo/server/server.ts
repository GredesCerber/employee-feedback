import { ComplaintStore } from '../../../api/src/store.js';
import type { Role, User } from '../../../api/src/model.js';
import { createDemoApp } from './app.js';
import { issueToken } from './authToken.js';
import { parseState, seed, STATE_KEY, stateDatabase, type DemoState, type SeedLanguage } from './state.js';

export interface DemoAccount { token: string; user: Pick<User, 'id' | 'name' | 'role'> }
type DemoStorage = Pick<Storage, 'getItem' | 'setItem'>;
/** Кем входит посетитель, пока этих людей не изменили в разделе администратора. */
const preferred: Record<Role, string> = { employee: 'employee-1', manager: 'manager-1', admin: 'admin-1' };
/** Запросы без изменения данных: подсказки, похожие обращения, перевод. */
const readOnlyPost = /\/(similar|suggest-category|advice|translations|login|logout)$/;

/** API в браузере: состояние живёт в localStorage и общее для вкладок. */
export function createDemoServer(storage: DemoStorage, language: () => SeedLanguage) {
  let running: { raw: string | null; state: DemoState; store: ComplaintStore; handle: (request: Request) => Promise<Response> } | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  const write = (state: DemoState) => {
    const raw = JSON.stringify(state);
    try { storage.setItem(STATE_KEY, raw); } catch { /* места нет: изменения действуют до перезагрузки */ }
    return storage.getItem(STATE_KEY);
  };
  async function start(fresh = false) {
    const raw = storage.getItem(STATE_KEY);
    // Другая вкладка что-то изменила или сбросила: продолжаем с её данными.
    if (!fresh && running && running.raw === raw) return running;
    const stored = fresh ? null : parseState(raw);
    const state = stored ?? seed(language());
    const store = new ComplaintStore(undefined, stateDatabase(state, () => { if (running?.state === state) running.raw = write(state); }));
    await store.hydrate();
    running = { raw: stored ? raw : write(state), state, store, handle: createDemoApp(store) };
    return running;
  }
  /** Запросы идут по очереди: смена данных не случается посреди ответа. */
  function next<T>(task: () => Promise<T>): Promise<T> {
    const result = queue.then(task);
    queue = result.catch(() => undefined);
    return result;
  }

  return {
    handle: (request: Request) => next(async () => {
      const { state, store, handle } = await start();
      const response = await handle(request);
      await store.flush();
      if (!state.touched && request.method !== 'GET' && response.ok && !readOnlyPost.test(new URL(request.url).pathname)) {
        // Отметка нужна и после перезагрузки: иначе смена языка приняла бы изменённые данные за исходные.
        state.touched = true;
        running!.raw = write(state);
      }
      return response;
    }),
    /** Вернуть исходные вымышленные данные. */
    reset: () => next(async () => { await start(true); }),
    /** Нетронутые данные показываем на языке интерфейса; введённое посетителем не трогаем. Ответ — сменились ли данные. */
    followLanguage: () => next(async () => {
      const { state } = await start();
      if (state.touched || state.language === language()) return false;
      await start(true);
      return true;
    }),
    account: (role: Role) => next(async (): Promise<DemoAccount | null> => {
      const { store } = await start();
      const users = store.users.filter(user => user.role === role);
      const user = users.find(entry => entry.id === preferred[role]) ?? users[0];
      return user ? { token: issueToken(user.id), user: { id: user.id, name: user.name, role: user.role } } : null;
    }),
    canOpen: (complaintId: string, account: DemoAccount) => next(async () => {
      const item = (await start()).store.get(complaintId);
      return Boolean(item) && (account.user.role !== 'employee' || item!.author.id === account.user.id);
    }),
  };
}
export type DemoServer = ReturnType<typeof createDemoServer>;
