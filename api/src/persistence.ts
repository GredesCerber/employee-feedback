import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, resolve } from 'node:path';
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

function readable(stored: unknown): Complaint | undefined {
  try {
    const item = validateBody<Complaint>('Complaint', withoutRemovedFields(stored));
    return Number.isSafeInteger(Number(item.number.slice(2))) ? item : undefined;
  } catch { return undefined; }
}

/** Optional single-writer JSON snapshot; no database or migration contract. */
export class FilePersistence {
  readonly path: string;
  private pendingRecovery?: Recovery;
  constructor(path: string) {
    if (!path.trim()) throw new Error('PERSIST_FILE must not be blank');
    this.path = resolve(path);
  }

  load(): Complaint[] | undefined {
    let text: string;
    try { text = fs.readFileSync(this.path, 'utf8'); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
    let data: unknown;
    try { data = JSON.parse(text); }
    catch { return this.recover({ reason: 'json_parse' }); }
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

  private recover(recovery: Recovery): undefined {
    this.pendingRecovery = recovery;
    this.backupInvalidFile(recovery);
    return undefined;
  }

  private backupInvalidFile({ reason, setAside }: Recovery): boolean {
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

  /** Recovery may start empty or with a part of the records, but must never erase an unbacked original. */
  saveInitial(records: Complaint[]): void {
    if (this.pendingRecovery) return;
    this.save(records);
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
    } finally {
      if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
    }
  }
}
