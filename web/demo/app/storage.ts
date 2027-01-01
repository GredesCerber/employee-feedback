/** На github.io все проекты автора делят одно хранилище, поэтому у ключей демо есть приставка. */
export const STORAGE_PREFIX = 'employee-feedback-demo:';
type Listener = () => void;

/** Хранилище с приставкой: код программы пользуется им как обычным localStorage и не видит чужих ключей. */
export class DemoStorage implements Storage {
  private readonly listeners = new Set<Listener>();
  /** Если браузер запрещает хранилище, демо работает из памяти до закрытия вкладки. */
  constructor(private readonly base: Storage) {}
  private keys(): string[] {
    return Array.from({ length: this.base.length }, (_, index) => this.base.key(index)!).filter(key => key.startsWith(STORAGE_PREFIX))
      .map(key => key.slice(STORAGE_PREFIX.length));
  }
  [name: string]: unknown;
  get length() { return this.keys().length; }
  key(index: number) { return this.keys()[index] ?? null; }
  getItem(key: string) { return this.base.getItem(STORAGE_PREFIX + key); }
  setItem(key: string, value: string) { this.base.setItem(STORAGE_PREFIX + key, value); this.notify(); }
  removeItem(key: string) { this.base.removeItem(STORAGE_PREFIX + key); this.notify(); }
  clear() { for (const key of this.keys()) this.base.removeItem(STORAGE_PREFIX + key); this.notify(); }
  /** Сбросить всё, кроме перечисленного. */
  clearExcept(kept: string[]) { for (const key of this.keys()) if (!kept.includes(key)) this.removeItem(key); }
  subscribe(listener: Listener) { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  private notify() { for (const listener of this.listeners) listener(); }
}

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();
  [name: string]: unknown;
  get length() { return this.values.size; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
  clear() { this.values.clear(); }
}

function install(name: 'localStorage' | 'sessionStorage'): DemoStorage {
  let base: Storage;
  try {
    base = window[name];
    base.setItem(`${STORAGE_PREFIX}probe`, '1'); base.removeItem(`${STORAGE_PREFIX}probe`);
  } catch { base = new MemoryStorage(); }
  const storage = new DemoStorage(base);
  Object.defineProperty(window, name, { configurable: true, value: storage });
  return storage;
}
export const installStorage = () => ({ local: install('localStorage'), session: install('sessionStorage') });
