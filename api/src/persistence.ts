import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { basename, dirname, join, resolve } from 'node:path';
import { historyText, validateBody } from './http.js';
import type { Complaint } from './model.js';

/** Old files and rows stay readable: fields that no longer exist are dropped, a history text over the limit is cut. */
export function withoutRemovedFields<T>(stored: T): T {
  if (typeof stored !== 'object' || stored === null) return stored;
  const { simulated: _simulated, attachments: _attachments, ...item } = stored as Record<string, unknown>;
  if (Array.isArray(item.history)) {
    item.history = item.history.map((event: unknown) => {
      if (typeof event !== 'object' || event === null) return event;
      const { simulated: _event, ...rest } = event as Record<string, unknown>;
      return typeof rest.text === 'string' ? { ...rest, text: historyText(rest.text) } : rest;
    });
  }
  return item as T;
}

/** `setAside`: positions of the unreadable records when the others are kept; undefined when nothing could be read. */
type Recovery = { reason: 'json_parse' | 'schema_validation'; setAside?: number[] };

/** Requests are numbered one by one, so a number from here on is damage: numbering after it would run out of exact integers. */
const numberLimit = 1e9;

function readable(stored: unknown): Complaint | undefined {
  try {
    const item = validateBody<Complaint>('Complaint', withoutRemovedFields(stored));
    return Number(item.number.slice(2)) < numberLimit ? item : undefined;
  } catch { return undefined; }
}

function usedNumber(value: unknown, pattern: RegExp): number {
  const used = typeof value === 'string' ? Number(pattern.exec(value)?.[1] ?? 0) : 0;
  return used < numberLimit ? used : 0;
}

/** The highest numbers of requests and of shared problems that the records use, unreadable ones included; ids of requests count too, they are built from the number. */
function highestNumbers(data: unknown): { request: number; problem: number } {
  const highest = { request: 0, problem: 0 };
  for (const stored of Array.isArray(data) ? data : []) {
    const { number, id, problem } = (stored ?? {}) as { number?: unknown; id?: unknown; problem?: { id?: unknown } | null };
    highest.request = Math.max(highest.request, usedNumber(number, /^A-(\d+)$/), usedNumber(id, /^complaint-(\d+)$/));
    highest.problem = Math.max(highest.problem, usedNumber(problem?.id, /^problem-(\d+)$/));
  }
  return highest;
}

/** Optional single-writer JSON snapshot; no database or migration contract. */
export class FilePersistence {
  readonly path: string;
  private pendingRecovery?: Recovery;
  /** The copy of a file whose readable records are kept, until the first write after it succeeds. */
  private unconfirmedCopy?: { path: string; recovery: Recovery };
  /** New requests are numbered above this: set-aside ones keep their numbers and addresses. */
  highestNumber = 0;
  /** The same for shared problems. */
  highestProblem = 0;
  constructor(path: string) {
    if (!path.trim()) throw new Error('PERSIST_FILE must not be blank');
    this.path = resolve(path);
  }

  load(): Complaint[] | undefined {
    // Before the file itself: without it the copies are all that is left.
    this.highestNumber = 0; this.highestProblem = 0;
    this.countCopiedNumbers();
    let text: string;
    try { text = fs.readFileSync(this.path, 'utf8'); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
    let data: unknown;
    try { data = JSON.parse(text); }
    catch { return this.recover({ reason: 'json_parse' }); }
    this.countNumbers(data);
    if (!Array.isArray(data)) return this.recover({ reason: 'schema_validation' });
    const records: Complaint[] = [], setAside: number[] = [];
    const ids = new Set<string>(), numbers = new Set<string>();
    for (const [index, stored] of data.entries()) {
      const item = readable(stored);
      if (!item || ids.has(item.id) || numbers.has(item.number)) { setAside.push(index); continue; }
      ids.add(item.id); numbers.add(item.number); records.push(item);
    }
    if (setAside.length === 0) return records;
    if (records.length === 0) return this.recover({ reason: 'schema_validation' });
    this.recover({ reason: 'schema_validation', setAside });
    return records;
  }

  private countNumbers(data: unknown): void {
    const { request, problem } = highestNumbers(data);
    this.highestNumber = Math.max(this.highestNumber, request);
    this.highestProblem = Math.max(this.highestProblem, problem);
  }

  /** After a restart the numbers of set-aside requests are only in the copies. */
  private countCopiedNumbers(): void {
    const folder = dirname(this.path);
    let names: string[] = [];
    try { names = fs.readdirSync(folder).filter(name => name.startsWith(`${basename(this.path)}.bak-`)); }
    catch { /* A folder that cannot be listed must not stop the start. */ }
    for (const name of names) {
      try { this.countNumbers(JSON.parse(fs.readFileSync(join(folder, name), 'utf8'))); }
      catch { /* A copy that cannot be read has no numbers to keep. */ }
    }
  }

  private recover(recovery: Recovery): undefined {
    this.pendingRecovery = recovery;
    this.backupInvalidFile(recovery);
    return undefined;
  }

  private backupInvalidFile(recovery: Recovery): boolean {
    const { reason, setAside } = recovery;
    // UUID suffix also distinguishes starts in the same millisecond or after a clock reset.
    let backupPath: string;
    do { backupPath = `${this.path}.bak-${new Date().toISOString().replace(/:/g, '-')}-${randomUUID()}`; }
    while (fs.existsSync(backupPath));
    let created = false;
    try {
      // With readable records the original stays in place until the next write replaces it.
      if (setAside) fs.copyFileSync(this.path, backupPath, fs.constants.COPYFILE_EXCL);
      else fs.renameSync(this.path, backupPath);
      this.pendingRecovery = undefined;
      if (setAside) this.unconfirmedCopy = { path: backupPath, recovery };
      created = true;
    } catch (error) {
      console.error(JSON.stringify({ level: 'error', code: 'PERSIST_BACKUP_FAILED', path: this.path,
        backupPath, reason, errorCode: (error as NodeJS.ErrnoException).code ?? 'UNKNOWN',
        message: 'Original snapshot preserved; writes blocked until backup succeeds.' }));
    }
    // Do not include malformed JSON or validation values: they may contain private text.
    process.emitWarning(JSON.stringify({ level: 'warn', path: this.path, backupPath, reason,
      backupCreated: created, ...(setAside ? { setAside } : {}),
      message: setAside ? 'Invalid records set aside; starting with the others.' : 'Invalid snapshot; starting without complaints.',
    }), { code: 'PERSIST_FILE_INVALID' });
    return created;
  }

  /** Writes are refused until a copy of the original is made. */
  get recoveryPending(): boolean { return this.pendingRecovery !== undefined; }

  /** Recovery may start empty or with a part of the records, but must never erase an unbacked original. */
  saveInitial(records: Complaint[]): void {
    if (this.pendingRecovery) return;
    try { this.save(records); }
    // The original is still in place: reading works, and the next write tries again.
    catch (error) { if (!this.pendingRecovery) throw error; }
  }

  save(records: Complaint[]): void {
    if (this.pendingRecovery && !this.backupInvalidFile(this.pendingRecovery)) {
      throw new Error('PERSIST_FILE backup must succeed before writing');
    }
    fs.mkdirSync(dirname(this.path), { recursive: true });
    const temporary = `${this.path}.${process.pid}.${randomUUID()}.tmp`;
    try {
      // The temporary file is a sibling so rename stays on the same filesystem.
      fs.writeFileSync(temporary, JSON.stringify(records), { encoding: 'utf8', flag: 'wx', mode: 0o600 });
      fs.renameSync(temporary, this.path);
      this.unconfirmedCopy = undefined;
    } catch (error) {
      this.dropUnconfirmedCopy(error);
      throw error;
    } finally {
      if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
    }
  }

  /** The write after the copy failed, so the original is still there: without this every attempt would leave one more copy. */
  private dropUnconfirmedCopy(error: unknown): void {
    if (!this.unconfirmedCopy) return;
    const { path: backupPath, recovery } = this.unconfirmedCopy;
    this.unconfirmedCopy = undefined;
    this.pendingRecovery = recovery;
    let backupRemoved = true;
    try { fs.unlinkSync(backupPath); } catch { backupRemoved = false; }
    console.error(JSON.stringify({ level: 'error', code: 'PERSIST_WRITE_FAILED', path: this.path, backupPath, backupRemoved,
      errorCode: (error as NodeJS.ErrnoException).code ?? 'UNKNOWN',
      message: 'Original snapshot preserved; the next write makes a new backup first.' }));
  }
}
