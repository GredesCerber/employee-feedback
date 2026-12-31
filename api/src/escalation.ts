import type { Complaint, Status } from './model.js';
import { terminalStatuses } from './model.js';

/**
 * Escalation is derived on read from the due date and the history (#413, #364) and is never stored,
 * so changing ESCALATION_INACTIVITY_H also changes the history derived for the past.
 * Inactivity warns before the deadline, the overdue ladder rules after it: an inactivity crossing
 * counts only when it falls strictly before dueAt.
 */
export type EscalationLevel = 0 | 1 | 2 | 3;
export interface EscalationEvent { level: Exclude<EscalationLevel, 0>; reason: string; at: string }

const HOUR = 3_600_000;
/** Five days: two days before the usual seven-day deadline. */
const DEFAULT_INACTIVITY_H = 120;
/** Hours after the due date; reasons are translated on the client by exact match. */
const overdueSteps = [
  { level: 1, hours: 1, reason: 'Срок рассмотрения истёк: напоминание ответственному.' },
  { level: 2, hours: 48, reason: 'Просрочка от 48 часов: эскалация руководителю направления.' },
  { level: 3, hours: 120, reason: 'Просрочка от 120 часов: эскалация администратору.' },
] as const;
export const INACTIVITY_REASON = 'Долго не было действий: эскалация руководителю направления.';

/** Inactivity threshold in milliseconds: env ESCALATION_INACTIVITY_H (positive integer), default 120 hours. */
export function inactivityMs(): number {
  const raw = process.env.ESCALATION_INACTIVITY_H;
  const hours = raw !== undefined && /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : DEFAULT_INACTIVITY_H;
  return (hours > 0 ? hours : DEFAULT_INACTIVITY_H) * HOUR;
}

/** Moments when somebody acted, oldest first. An assignment by the system (actor null) is not an action. */
function activity(item: Complaint): { at: number; toStatus: Status | null }[] {
  const points = item.history.filter(event => event.kind !== 'assigned' || event.actor !== null)
    .map(event => ({ at: Date.parse(event.createdAt), toStatus: event.toStatus }));
  // updatedAt and firstResponseAt may be newer than the history (stored or seeded records). Both are kept
  // as points, so a crossing already derived from them does not move after the next action.
  for (const value of [item.firstResponseAt, item.updatedAt]) {
    if (value) points.push({ at: Date.parse(value), toStatus: null });
  }
  return points.sort((a, b) => a.at - b.at);
}

/** Every threshold crossed up to `now` (or up to closing), oldest first. */
export function escalationEvents(item: Complaint, now = Date.now()): EscalationEvent[] {
  const end = terminalStatuses.includes(item.status) ? Date.parse(item.closedAt ?? item.updatedAt) : now;
  const found: { level: EscalationEvent['level']; reason: string; at: number }[] = [];
  const due = Date.parse(item.dueAt);
  for (const step of overdueSteps) {
    const at = due + step.hours * HOUR;
    if (at <= end) found.push({ level: step.level, reason: step.reason, at });
  }
  const threshold = inactivityMs();
  const points = activity(item);
  let status: Status | null = null;
  points.forEach((point, index) => {
    status = point.toStatus ?? status;
    // Waiting for the author's answer is not the manager's inactivity.
    if (status === 'awaiting_clarification') return;
    const gapEnd = Math.min(points[index + 1]?.at ?? end, end);
    const crossed = point.at + threshold;
    if (crossed <= gapEnd && crossed < due) found.push({ level: 2, reason: INACTIVITY_REASON, at: crossed });
  });
  // One event per level and moment, so ids built from them stay unique.
  const unique = new Map(found.map(event => [`${event.level}-${event.at}`, event]));
  return [...unique.values()].sort((a, b) => a.at - b.at || a.level - b.level)
    .map(event => ({ level: event.level, reason: event.reason, at: new Date(event.at).toISOString() }));
}

/**
 * Current level of an open request, which an action can lower: the overdue level at `now`, or 2 while the silence
 * since the last activity has reached the threshold (before dueAt). Past crossings stay in escalationEvents only.
 */
export function escalationOf(item: Complaint, now = Date.now()): { level: EscalationLevel; reason: string | null } {
  let level: EscalationLevel = 0;
  let reason: string | null = null;
  if (terminalStatuses.includes(item.status)) return { level, reason };
  const due = Date.parse(item.dueAt);
  for (const step of overdueSteps) {
    if (due + step.hours * HOUR <= now) ({ level, reason } = step);
  }
  const last = activity(item).at(-1);
  const crossed = last ? last.at + inactivityMs() : Infinity;
  if (level < 2 && item.status !== 'awaiting_clarification' && crossed <= now && crossed < due) {
    return { level: 2, reason: INACTIVITY_REASON };
  }
  return { level, reason };
}
