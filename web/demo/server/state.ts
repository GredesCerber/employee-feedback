import type { Complaint } from '../../../api/src/model.js';
import type { AuditEntry, DatabasePersistence, DirectorySnapshot } from '../../../api/src/pg-persistence.js';
import { dataset } from '../../../tests/fixtures/dataset.mjs';

export type SeedLanguage = 'ru' | 'en';
/** Всё, что меняет посетитель. `touched` — были ли изменения: нетронутые данные можно показать на другом языке. */
export interface DemoState {
  version: 1; language: SeedLanguage; touched: boolean;
  complaints: Complaint[]; directory: DirectorySnapshot; audit: AuditEntry[];
}
export const STATE_KEY = 'data';
const AUDIT_LIMIT = 500;

/** Вымышленные обращения тестов и снимков экрана, с датами относительно сегодняшнего дня. */
export function seed(language: SeedLanguage): DemoState {
  const { users, categories, complaints } = dataset({ relative: true, lang: language });
  return { version: 1, language, touched: false, audit: [], complaints: complaints as Complaint[],
    directory: { users: users as DirectorySnapshot['users'], categories, inactive: [] } };
}

export function parseState(raw: string | null): DemoState | null {
  try {
    const value = JSON.parse(raw ?? 'null') as Partial<DemoState> | null;
    return value?.version === 1 && Array.isArray(value.complaints) && Array.isArray(value.directory?.users)
      && Array.isArray(value.directory.categories) && Array.isArray(value.directory.inactive) && Array.isArray(value.audit) ? value as DemoState : null;
  } catch { return null; }
}

/** «База данных» демо: то же место в ComplaintStore, которое в программе занимает PostgreSQL. */
export function stateDatabase(state: DemoState, changed: () => void): DatabasePersistence {
  const put = (items: Complaint[]) => {
    for (const item of items) {
      const index = state.complaints.findIndex(entry => entry.id === item.id);
      if (index < 0) state.complaints.push(item); else state.complaints[index] = item;
    }
    changed();
  };
  return {
    async load() { return state.complaints; },
    async save(item) { put([item]); },
    async saveMany(items) { put(items); },
    async loadDirectory() { return state.directory; },
    async saveDirectory(snapshot) { state.directory = { ...snapshot, credentials: {} }; changed(); },
    async appendAudit(entry) { state.audit = [...state.audit, entry].slice(-AUDIT_LIMIT); changed(); },
    async loadAudit() { return [...state.audit]; },
    async close() {},
  };
}
