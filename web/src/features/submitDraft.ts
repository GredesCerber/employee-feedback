import type { components } from '../api/client';
import type { LocationPoint } from './MapPicker';

/**
 * Черновик формы подачи (#312 A2). Хранится в sessionStorage отдельно для каждого пользователя:
 * живёт, пока открыта вкладка, переживает уход на другие экраны и обратно.
 * Очищается после успешной отправки и кнопкой «Очистить»; после ошибки отправки остаётся.
 */
export type ComplaintType = components['schemas']['ComplaintType'];
export type SubmitDraft = {
  type: ComplaintType;
  categoryId: string;
  description: string;
  solution: string;
  anonymous: boolean;
  location?: LocationPoint;
  /** Шаг формы, на котором остановились; нет значения — первый. */
  step?: number | undefined;
};

export const DRAFT_KEY_PREFIX = 'employee-feedback.submit-draft.';
const types: readonly ComplaintType[] = ['problem', 'suggestion', 'praise'];

export function draftKey(userId: string): string {
  return `${DRAFT_KEY_PREFIX}${userId}`;
}

export function isEmptyDraft(draft: SubmitDraft): boolean {
  return draft.type === 'problem' && !draft.categoryId && !draft.description.trim() && !draft.solution.trim()
    && !draft.anonymous && !draft.location;
}

function validPoint(value: unknown): LocationPoint | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { latitude, longitude } = value as Record<string, unknown>;
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return undefined;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return undefined;
  return { latitude, longitude };
}

/** Читает черновик; повреждённые или чужие данные и недоступное хранилище дают undefined. */
export function readDraft(userId: string): SubmitDraft | undefined {
  try {
    const raw = sessionStorage.getItem(draftKey(userId));
    if (!raw) return undefined;
    const value = JSON.parse(raw) as Record<string, unknown>;
    if (!value || typeof value !== 'object') return undefined;
    const draft: SubmitDraft = {
      type: types.includes(value.type as ComplaintType) ? value.type as ComplaintType : 'problem',
      categoryId: typeof value.categoryId === 'string' ? value.categoryId : '',
      description: typeof value.description === 'string' ? value.description : '',
      solution: typeof value.solution === 'string' ? value.solution : '',
      anonymous: value.anonymous === true,
      ...(validPoint(value.location) ? { location: validPoint(value.location) } : {}),
      ...(value.step === 2 || value.step === 3 ? { step: value.step } : {}),
    };
    return isEmptyDraft(draft) ? undefined : draft;
  } catch {
    return undefined;
  }
}

/** Пустой черновик не храним: удаляем ключ. Ошибки хранилища (приватный режим, квота) молча игнорируются. */
export function writeDraft(userId: string, draft: SubmitDraft): void {
  try {
    if (isEmptyDraft(draft)) sessionStorage.removeItem(draftKey(userId));
    else sessionStorage.setItem(draftKey(userId), JSON.stringify(draft));
  } catch { /* хранилище недоступно: форма работает без черновика */ }
}

export function clearDraft(userId: string): void {
  try { sessionStorage.removeItem(draftKey(userId)); } catch { /* хранилище недоступно */ }
}
