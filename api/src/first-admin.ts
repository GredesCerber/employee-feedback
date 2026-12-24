import type { ComplaintStore } from './store.js';

/** The same limits as AdminUserInput.password in the contract. */
const MIN_LENGTH = 8;
const MAX_LENGTH = 100;

export type FirstAdmin = { state: 'exists' } | { state: 'missing' } | { state: 'created'; login: string };

/**
 * A new installation has no accounts, so the first administrator comes from ADMIN_PASSWORD.
 * An account is only ever added: existing people, roles and passwords are never changed here,
 * and the variable is ignored as soon as some active administrator can sign in.
 */
export function ensureFirstAdmin(store: ComplaintStore, password = process.env.ADMIN_PASSWORD): FirstAdmin {
  if (store.users.some(user => user.role === 'admin' && store.hasPassword(user.id))) return { state: 'exists' };
  if (!password) return { state: 'missing' };
  if (password.length < MIN_LENGTH || password.length > MAX_LENGTH) {
    throw new Error(`ADMIN_PASSWORD must be ${MIN_LENGTH} to ${MAX_LENGTH} characters long`);
  }
  // Sign-in also works by name, so the new account must not share one with an older account.
  const names = new Set(store.allUsers.map(user => user.name.toLowerCase()));
  let name = 'Администратор';
  for (let n = 2; names.has(name.toLowerCase()); n += 1) name = `Администратор ${n}`;
  const admin = store.addUser({ name, role: 'admin', departmentId: 'administration', password });
  store.audit({ actorId: null, actorName: null, action: 'Создан первый администратор', target: admin.id, detail: null });
  return { state: 'created', login: admin.id };
}
