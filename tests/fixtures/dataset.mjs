// Синтетические данные для тестов и снимков экрана: 20 обращений, люди и категории.
// Программа их не загружает: новая установка начинает с пустого списка (api/data/defaults.json).
import { readFileSync } from 'node:fs';

const readJson = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
/** Русские строки задают id и порядок, английские — те же обращения с другими текстами. */
const sourceRows = readJson('./complaints.json');
const englishRows = readJson('./complaints.en.json');
if (englishRows.length !== sourceRows.length || englishRows.some((row, index) => row.number !== sourceRows[index].number)) {
  throw new Error('complaints.en.json must match complaints.json row by row');
}

const terminalStatuses = ['implemented', 'rejected', 'closed'];
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const DUE_DAYS = 7;
/** Категория без ответственного: обращения уходят в общую очередь. */
export const UNASSIGNED_CATEGORY = 'no_rule';
/** Часы до первого ответа при относительных датах: не больше 12, чтобы ответ не оказался в будущем. */
const relativeResponseHours = [1, 3, 6, 2, 12];

/**
 * relative: false — постоянные даты от 2026-11-01 09:xx UTC; true — отсчёт от начала текущего дня (UTC):
 * строки 1–5 созданы 8–9 дней назад и просрочены, строки 6–20 — 1–6 дней назад.
 */
function createdAtMs(index, relative, now) {
  if (!relative) return Date.UTC(2026, 10, 1, 9, index);
  const dayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const daysAgo = index < 2 ? 9 : index < 5 ? 8 : 6 - Math.floor(((index - 5) * 6) / 15);
  return dayStart - daysAgo * DAY + 9 * HOUR + index * 60_000;
}

/** Данные в форме `initialData` из api/src/defaults.ts. Каждый вызов возвращает новую копию. */
export function dataset({ relative = false, lang = 'ru' } = {}) {
  const english = lang === 'en';
  const rows = english ? englishRows : sourceRows;
  const nameOf = (source, field) => rows[sourceRows.findIndex(row => row[field] === source)][field];
  const authorNames = [...new Set(sourceRows.map(row => row.author))];
  const assigneeNames = [...new Set(sourceRows.map(row => row.assignee))];
  const users = [
    ...authorNames.map((name, index) => ({
      id: name === 'Сотрудник закупок' ? 'employee-1' : name === 'Сотрудник бухгалтерии' ? 'employee-2' : `employee-${index + 3}`,
      name: nameOf(name, 'author'), role: 'employee', departmentId: sourceRows.find(row => row.author === name).departmentId,
    })),
    ...assigneeNames.map((name, index) => ({
      id: `manager-${index + 1}`, name: nameOf(name, 'assignee'), role: 'manager',
      departmentId: sourceRows.find(row => row.assignee === name).departmentId,
    })),
    { id: 'admin-1', name: english ? 'Administrator' : 'Администратор', role: 'admin', departmentId: 'administration' },
  ];
  const categories = [...new Set(rows.map(row => row.categoryId))].map(id => {
    const row = rows.find(entry => entry.categoryId === id);
    return { id, name: row.category, dueInDays: DUE_DAYS,
      assigneeId: users.find(user => user.name === row.assignee && user.role === 'manager').id };
  }).concat([{ id: UNASSIGNED_CATEGORY, name: english ? 'Unassigned category' : 'Категория без ответственного', dueInDays: DUE_DAYS, assigneeId: null }]);
  const feedback = {
    'A-008': { understood: true, solved: true, comment: english ? 'A mentor was assigned, all clear.' : 'Наставник назначен, всё понятно.' },
    'A-017': { understood: true, solved: false },
  };
  const now = new Date();
  const complaints = rows.map((row, index) => {
    const author = users.find(user => user.name === row.author && user.role === 'employee');
    const assignee = users.find(user => user.name === row.assignee && user.role === 'manager');
    const createdMs = createdAtMs(index, relative, now);
    const createdAt = new Date(createdMs).toISOString();
    const responseHours = relative ? relativeResponseHours[index % relativeResponseHours.length] : 1;
    const firstResponseAt = row.status === 'new' ? null : new Date(createdMs + responseHours * HOUR).toISOString();
    const closedAt = terminalStatuses.includes(row.status) ? new Date(createdMs + DAY).toISOString() : null;
    return {
      id: `complaint-${index + 1}`, number: row.number, type: row.type, categoryId: row.categoryId,
      departmentId: row.departmentId, author, description: row.description, proposedSolution: null,
      priority: row.priority, status: row.status, assignee,
      routing: { queue: 'assigned', reason: 'category_rule' }, createdAt, updatedAt: closedAt ?? firstResponseAt ?? createdAt,
      dueAt: new Date(createdMs + DUE_DAYS * DAY).toISOString(), firstResponseAt, closedAt, overdue: false,
      comments: ['A-005', 'A-013'].includes(row.number) ? [{
        id: `seed-clarification-${index + 1}`, author: assignee, kind: 'clarification_request', text: row.nextAction, createdAt: firstResponseAt,
      }] : [],
      history: [{ id: `seed-event-${index + 1}`, kind: 'created', actor: author, createdAt,
        fromStatus: null, toStatus: row.status, text: 'Обращение зарегистрировано.' }],
      decision: closedAt ? { outcome: row.status, explanation: row.nextAction, actions: null, author: assignee, createdAt: closedAt } : null,
      nextAction: row.nextAction,
      ...(feedback[row.number] && closedAt ? { feedback: { ...feedback[row.number], createdAt: new Date(createdMs + DAY + HOUR).toISOString() } } : {}),
    };
  });
  return structuredClone({ users, categories, complaints });
}
