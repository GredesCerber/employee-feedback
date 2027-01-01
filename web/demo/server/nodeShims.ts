/** Браузерная замена node:fs, node:crypto и node:path для кода API. Файлов в демо нет: обращение к ним — ошибка. */
const unavailable = (): never => { throw new Error('The demo has no file system'); };

export const existsSync = () => false;
export const readFileSync: () => string = unavailable;
export const writeFileSync: () => void = unavailable;
export const renameSync: () => void = unavailable;
export const basename: () => string = unavailable;
export const dirname: () => string = unavailable;
export const join: () => string = unavailable;
export const resolve: () => string = unavailable;
export default {};

/** crypto.randomUUID есть только на https и localhost; номер нужен лишь для отличия записей журнала. */
export const randomUUID = () => globalThis.crypto?.randomUUID?.() ?? `demo-${Date.now()}-${Math.random().toString(16).slice(2)}`;
