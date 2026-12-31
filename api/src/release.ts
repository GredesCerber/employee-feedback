import type { Complaint } from './model.js';
import { terminalStatuses } from './model.js';
import type { ComplaintStore } from './store.js';

/** People of the directory who can no longer be responsible: deactivated, or not a manager any more. */
export function unavailableAssignees(store: ComplaintStore): Set<string> {
  return new Set(store.allUsers.filter(user => !user.active || user.role !== 'manager').map(user => user.id));
}

/** Back to the fallback queue. updatedAt stays: nobody acted on the request, so its inactivity goes on (escalation.ts). */
export function releaseComplaint(item: Complaint, at: string): void {
  item.assignee = null;
  item.routing = { queue: 'unassigned', reason: 'no_rule' };
  if (item.status !== 'awaiting_clarification') item.nextAction = 'Ожидается назначение ответственного руководителем.';
  item.history.push({ id: `${item.id}-event-${String(item.history.length + 1).padStart(6, '0')}`,
    kind: 'assigned', actor: null, createdAt: at, fromStatus: null, toStatus: null,
    text: 'Ответственный больше недоступен. Обращение в запасной очереди руководителя.' });
}

/** Open complaints of people who can no longer be responsible go back to the fallback queue, like their categories do. */
export function releaseUnavailable(store: ComplaintStore): void {
  const unavailable = unavailableAssignees(store);
  const released = store.list().filter(item => item.assignee && unavailable.has(item.assignee.id) && !terminalStatuses.includes(item.status));
  for (const item of released) releaseComplaint(item, new Date(Math.max(Date.now(), Date.parse(item.updatedAt))).toISOString());
  if (released.length > 0) store.saveMany(released);
}
