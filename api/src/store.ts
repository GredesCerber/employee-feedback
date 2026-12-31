import type { Category, Complaint, ReferenceData, User } from './model.js';
import { defaults, type InitialData } from './defaults.js';
import { FilePersistence, withoutRemovedFields } from './persistence.js';
import type { AuditEntry, DatabasePersistence, DirectorySnapshot } from './pg-persistence.js';
import { randomUUID } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import { checkPassword, hashPassword } from './auth-token.js';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

/** Complaints and the directory in memory, written through to a file or a database when one is configured. */
export class ComplaintStore {
  private readonly records = new Map<string, Complaint>();
  private readonly persistence?: FilePersistence;

  private readonly database?: DatabasePersistence;
  /** Complaints not yet confirmed by the database; the newest snapshot per id wins. */
  private readonly dirty = new Map<string, Complaint>();
  /** Pending complaints that must share a transaction: complaint id -> its group. */
  private readonly dirtyGroups = new Map<string, Set<string>>();
  private draining: Promise<void> | null = null;
  private retryTimer: NodeJS.Timeout | null = null;
  /** Last database write error, null after a fully successful drain. */
  writeError: unknown = null;
  retryDelayMs = 5_000;
  /** Error codes of the current attempt and of the one before it: the same trouble is logged once, not with every retry. */
  private errorCodes = new Set<unknown>();
  private previousErrorCodes = new Set<unknown>();
  /** Set by the app: a failed database write, a change of its error code and the recovery are logged there. */
  log?: Pick<FastifyBaseLogger, 'info' | 'error'>;

  /** `database` (DATABASE_URL) takes precedence over the single-file snapshot (PERSIST_FILE). */
  constructor(persistFile?: string, database?: DatabasePersistence, private readonly initial?: InitialData) {
    this.database = database;
    this.userList = structuredClone(initial?.users ?? []);
    this.categoryList = structuredClone(initial?.categories ?? defaults.categories);
    if (persistFile !== undefined && !database) {
      this.persistence = new FilePersistence(persistFile);
      for (const item of this.persistence.load() ?? []) this.records.set(item.id, structuredClone(item));
      this.directoryFile = `${persistFile}.directory.json`;
      if (existsSync(this.directoryFile)) {
        let snapshot: unknown;
        try { snapshot = JSON.parse(readFileSync(this.directoryFile, 'utf8')); } catch { /* reported by applyDirectory */ }
        this.applyDirectory(snapshot, this.directoryFile);
      }
    }
  }

  private directoryFile?: string;
  private auditLog: AuditEntry[] = [];
  /** Password hashes by user id; a user without one cannot sign in. */
  private credentials = new Map<string, string>();

  setPassword(userId: string, password: string): void { this.changeDirectory(() => this.credentials.set(userId, hashPassword(password))); }
  hasPassword(userId: string): boolean { return this.credentials.has(userId); }
  verifyPassword(userId: string, password: string): boolean {
    const stored = this.credentials.get(userId);
    return stored !== undefined && checkPassword(password, stored);
  }
  /** Append to the action journal (memory and database; file mode keeps it in memory); never throws into a request. */
  audit(entry: Omit<AuditEntry, 'id' | 'at'>): void {
    const full: AuditEntry = { id: randomUUID(), at: new Date().toISOString(), ...entry };
    this.auditLog.push(full);
    if (this.auditLog.length > 500) this.auditLog.shift();
    void this.database?.appendAudit?.(full).catch(() => undefined);
  }
  recentAudit(limit: number): AuditEntry[] { return structuredClone(this.auditLog.slice(-limit).reverse()); }

  private directoryDirty: { snapshot: DirectorySnapshot } | null = null;

  /** An unreadable directory stops the start: going on without it would overwrite every account with the next change. */
  private applyDirectory(stored: unknown, source: string): void {
    if (!isDirectory(stored)) {
      throw new Error(`Stored users and routing rules are damaged (${source}). Nothing was changed: restore them from a backup or remove them to start over.`);
    }
    const snapshot = stored;
    this.userList = structuredClone(snapshot.users);
    this.inactive.clear();
    for (const id of snapshot.inactive) this.inactive.add(id);
    this.credentials = new Map(Object.entries(snapshot.credentials ?? {}));
    this.categoryList = structuredClone(snapshot.categories);
  }

  private directorySnapshot(): DirectorySnapshot {
    return { users: structuredClone(this.userList), inactive: [...this.inactive], categories: structuredClone(this.categoryList),
      credentials: Object.fromEntries(this.credentials) };
  }
  /** One administrator change is one write. A failed file write is undone in memory and reported, never shown as success. */
  private changeDirectory<T>(change: () => T): T {
    const before = this.directorySnapshot();
    const result = change();
    const snapshot = this.directorySnapshot();
    if (this.directoryFile) {
      try {
        writeFileSync(`${this.directoryFile}.tmp`, JSON.stringify(snapshot), { mode: 0o600 });
        renameSync(`${this.directoryFile}.tmp`, this.directoryFile);
      } catch (error) {
        this.applyDirectory(before, this.directoryFile);
        throw error;
      }
    }
    if (this.database?.saveDirectory) { this.directoryDirty = { snapshot }; void this.flush(); }
    return result;
  }

  /** Load stored complaints from the database; call before saveInitial(). */
  async hydrate(): Promise<void> {
    if (!this.database) return;
    for (const item of await this.database.load()) this.records.set(item.id, structuredClone(withoutRemovedFields(item)));
    const directory = await this.database.loadDirectory?.();
    if (directory !== null && directory !== undefined) this.applyDirectory(directory, 'app_state.directory');
    this.auditLog = (await this.database.loadAudit?.(500)) ?? [];
  }

  /** Writes every pending complaint; failures stay pending and are retried (next write, flush or timer). */
  flush(): Promise<void> {
    if (!this.database) return Promise.resolve();
    this.draining ??= this.drain().finally(() => { this.draining = null; });
    return this.draining;
  }

  /** Changes the database has not confirmed yet; undefined without a database. */
  get pendingWrites(): number | undefined {
    return this.database ? this.dirty.size + (this.directoryDirty ? 1 : 0) : undefined;
  }

  /** Only the code and the message are logged: the other fields of a PostgreSQL error can quote the stored text. */
  private writeFailed(error: unknown): void {
    this.writeError = error;
    const { code, message } = error as { code?: unknown; message?: unknown };
    const known = this.errorCodes.has(code) || this.previousErrorCodes.has(code);
    this.errorCodes.add(code);
    if (!known) this.log?.error({ event: 'database_write_failed', code, reason: message, pendingWrites: this.pendingWrites },
      'a database write failed; the changes are kept in memory and retried');
    this.scheduleRetry();
  }

  private async drain(): Promise<void> {
    const database = this.database!;
    this.previousErrorCodes = this.errorCodes;
    this.errorCodes = new Set();
    let failed = false;
    while (this.directoryDirty && database.saveDirectory) {
      const pending = this.directoryDirty;
      try {
        await database.saveDirectory(pending.snapshot);
        if (this.directoryDirty === pending) this.directoryDirty = null;
      } catch (error) {
        this.writeFailed(error);
        failed = true;
        break;
      }
    }
    // A group queued by saveMany shares a transaction; unrelated complaints are written one by one,
    // so a row the database refuses does not hold back the others.
    const pending = [...this.dirty];
    const batches = new Map<Set<string> | string, [string, Complaint][]>();
    for (const entry of pending) {
      const key = (database.saveMany && this.dirtyGroups.get(entry[0])) || entry[0];
      batches.set(key, [...(batches.get(key) ?? []), entry]);
    }
    for (const batch of batches.values()) {
      try {
        if (batch.length > 1) await database.saveMany!(batch.map(([, item]) => item));
        else await database.save(batch[0]![1]);
        for (const [id, item] of batch) if (this.dirty.get(id) === item) { this.dirty.delete(id); this.dirtyGroups.delete(id); }
      } catch (error) {
        this.writeFailed(error);
        failed = true;
        // Last in line for the next attempt: it starts with the other changes.
        for (const [id] of batch) { const latest = this.dirty.get(id)!; this.dirty.delete(id); this.dirty.set(id, latest); }
        // Anything but a refused change means that the database is unavailable: the rest waits for the retry.
        if (!isRefusedChange(error)) return;
      }
    }
    if (failed) return;
    // Writes queued while draining.
    if (this.dirty.size > 0 || this.directoryDirty) return this.drain();
    if (this.writeError !== null) this.log?.info({ event: 'database_write_recovered' }, 'database writes work again');
    this.writeError = null;
  }

  private scheduleRetry(): void {
    if (this.retryTimer) return;
    this.retryTimer = setTimeout(() => { this.retryTimer = null; void this.flush(); }, this.retryDelayMs);
    this.retryTimer.unref();
  }

  private enqueue(item: Complaint): void {
    if (!this.database) return;
    this.dirty.set(item.id, structuredClone(item));
    void this.flush();
  }

  /** Directory: administrators add users, change roles and routing. */
  private userList: User[];
  private readonly inactive = new Set<string>();
  private categoryList: Category[];

  /** Active users only: a deactivated user can no longer act (identity() answers 401). */
  get users(): User[] { return structuredClone(this.userList.filter(user => !this.inactive.has(user.id))); }
  get referenceData(): ReferenceData {
    const active = this.users;
    return { departments: structuredClone(defaults.departments), categories: structuredClone(this.categoryList),
      assignees: active.filter(user => user.role === 'manager') };
  }
  /** Every user including deactivated ones, for the admin section. */
  get allUsers(): (User & { active: boolean })[] {
    return structuredClone(this.userList).map(user => ({ ...user, active: !this.inactive.has(user.id) }));
  }
  /** Ids of current users and of people in stored complaints: a new user must never inherit someone's requests. */
  private knownIds(): Set<string> {
    const ids = new Set(this.userList.map(user => user.id));
    for (const item of this.records.values()) { ids.add(item.author.id); if (item.assignee) ids.add(item.assignee.id); }
    return ids;
  }
  addUser(input: { name: string; role: User['role']; departmentId: string; password?: string }): User & { active: boolean } {
    let n = this.userList.length + 1;
    const taken = this.knownIds();
    while (taken.has(`${input.role}-${n}`)) n += 1;
    const user: User = { id: `${input.role}-${n}`, name: input.name, role: input.role, departmentId: input.departmentId };
    this.changeDirectory(() => {
      this.userList.push(user);
      if (input.password) this.credentials.set(user.id, hashPassword(input.password));
    });
    return { ...structuredClone(user), active: true };
  }
  updateUser(id: string, patch: { name?: string; role?: User['role']; departmentId?: string; active?: boolean; password?: string }): (User & { active: boolean }) | undefined {
    if (!this.userList.some(candidate => candidate.id === id)) return undefined;
    return this.changeDirectory(() => {
      const user = this.userList.find(candidate => candidate.id === id)!;
      if (patch.password) this.credentials.set(id, hashPassword(patch.password));
      if (patch.name !== undefined) user.name = patch.name;
      if (patch.role !== undefined) user.role = patch.role;
      if (patch.departmentId !== undefined) user.departmentId = patch.departmentId;
      if (patch.active === false) this.inactive.add(id); else if (patch.active === true) this.inactive.delete(id);
      // A user who is no longer an active manager cannot stay responsible for a category: back to the fallback queue.
      if (user.role !== 'manager' || this.inactive.has(id)) {
        for (const category of this.categoryList) if (category.assigneeId === id) category.assigneeId = null;
      }
      return { ...structuredClone(user), active: !this.inactive.has(id) };
    });
  }
  updateCategory(id: string, patch: { assigneeId?: string | null; dueInDays?: number; name?: string }): Category | undefined {
    if (!this.categoryList.some(candidate => candidate.id === id)) return undefined;
    return this.changeDirectory(() => {
      const category = this.categoryList.find(candidate => candidate.id === id)!;
      Object.assign(category, patch);
      return structuredClone(category);
    });
  }

  /** Creates the snapshot file on the first start and adds the initial complaints, if any were passed. */
  saveInitial(): void {
    const snapshot = new Map(this.records);
    for (const complaint of this.initial?.complaints ?? []) {
      if (!snapshot.has(complaint.id)) snapshot.set(complaint.id, structuredClone(complaint));
    }
    this.persistence?.saveInitial([...snapshot.values()]);
    for (const [id, item] of snapshot) {
      if (!this.records.has(id)) this.enqueue(item);
      this.records.set(id, item);
    }
  }

  /** File mode: requests are read-only until a copy of the damaged file is made. */
  get readOnly(): boolean { return this.persistence?.recoveryPending ?? false; }
  list(): Complaint[] { return structuredClone([...this.records.values()]); }
  nextNumber(): number {
    return Math.max(this.persistence?.highestNumber ?? 0, ...this.list().map(item => Number(item.number.slice(2)))) + 1;
  }
  nextProblemNumber(): number {
    return Math.max(this.persistence?.highestProblem ?? 0, ...this.list().map(item => Number(item.problem?.id.replace('problem-', '')) || 0)) + 1;
  }
  save(item: Complaint): void { this.saveMany([item]); }
  /** All or nothing: one file write, one database transaction (a common problem changes several complaints). */
  saveMany(items: Complaint[]): void {
    const copies = items.map(item => structuredClone(item));
    const snapshot = new Map(this.records);
    for (const copy of copies) snapshot.set(copy.id, copy);
    // Publish memory only after successful disk replacement. Failed writes are atomic too.
    this.persistence?.save([...snapshot.values()]);
    for (const copy of copies) this.records.set(copy.id, copy);
    if (!this.database) return;
    for (const copy of copies) this.dirty.set(copy.id, structuredClone(copy));
    if (copies.length > 1) {
      // Overlapping pending groups become one.
      const group = new Set(copies.flatMap(copy => [copy.id, ...(this.dirtyGroups.get(copy.id) ?? [])]));
      for (const id of group) if (this.dirty.has(id)) this.dirtyGroups.set(id, group);
    }
    void this.flush();
  }
  get(id: string): Complaint | undefined {
    const record = this.records.get(id);
    return record ? structuredClone(record) : undefined;
  }
}

/** PostgreSQL refused this very change: SQLSTATE classes 22 (data), 23 (constraint) and 54 (size limits). */
function isRefusedChange(error: unknown): boolean {
  return /^(?:22|23|54)[0-9A-Z]{3}$/.test(String((error as { code?: unknown }).code));
}

function isDirectory(value: unknown): value is DirectorySnapshot {
  if (typeof value !== 'object' || value === null) return false;
  const { users, categories, inactive, credentials } = value as Partial<Record<keyof DirectorySnapshot, unknown>>;
  const rows = (list: unknown, ...fields: string[]) => Array.isArray(list)
    && list.every(row => typeof row === 'object' && row !== null && fields.every(field => typeof (row as Record<string, unknown>)[field] === 'string'));
  return rows(users, 'id', 'name', 'role', 'departmentId') && rows(categories, 'id', 'name')
    && Array.isArray(inactive) && inactive.every(id => typeof id === 'string')
    && (credentials === undefined || (typeof credentials === 'object' && credentials !== null
      && Object.values(credentials).every(hash => typeof hash === 'string')));
}
