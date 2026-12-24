import type { Role } from '../app/session';

/** Ключ localStorage: JSON-объект «id пользователя» → id обращения. Хранится только id. */
export const LAST_COMPLAINT_KEY = 'employee-feedback.last-complaint.v2';

// Запасная память на сессию: нужна только когда localStorage недоступен или не принимает запись.
const memory = new Map<string, string>();

/** null — хранилище недоступно; {} — доступно, но пусто или испорчено. */
function readMap(): Record<string, string> | null {
  let raw: string | null;
  try {
    raw = localStorage.getItem(LAST_COMPLAINT_KEY);
  } catch {
    return null;
  }
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
  } catch {
    return {};
  }
}

function writeMap(value: Record<string, string>): boolean {
  try {
    localStorage.setItem(LAST_COMPLAINT_KEY, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** id последнего успешно открытого обращения этого пользователя или null. */
export function readLastComplaint(userId: string): string | null {
  const map = readMap();
  if (map === null) return memory.get(userId) ?? null;
  return map[userId] ?? null;
}

/** Запомнить обращение, которое успешно загрузилось. */
export function rememberLastComplaint(userId: string, complaintId: string): void {
  const map = readMap();
  if (map !== null && writeMap({ ...map, [userId]: complaintId })) {
    memory.delete(userId);
    return;
  }
  memory.set(userId, complaintId);
}

/**
 * Забыть указатель. Если передан complaintId, стирается только совпадающий указатель,
 * чтобы сетевой сбой или чужой id не стирали последнее обращение.
 */
export function forgetLastComplaint(userId: string, complaintId?: string): void {
  const current = readLastComplaint(userId);
  if (complaintId !== undefined && current !== complaintId) return;
  memory.delete(userId);
  const map = readMap();
  if (map !== null && userId in map) {
    const next = { ...map };
    delete next[userId];
    writeMap(next);
  }
}

/** Путь к карточке обращения для роли: сотрудник — /my, руководитель — /queue. */
export function lastComplaintPath(role: Role, complaintId: string): string {
  return `${role === 'manager' ? '/queue' : '/my'}/${complaintId}`;
}
