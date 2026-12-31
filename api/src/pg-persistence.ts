import pg from 'pg';
import type { Category, Complaint, User } from './model.js';

/** Users, deactivation flags and routing rules edited by an administrator; survives restarts. */
export interface DirectorySnapshot { users: User[]; inactive: string[]; categories: Category[]; credentials?: Record<string, string> }

/** One journal row: who did what and when. */
export interface AuditEntry { id: string; at: string; actorId: string | null; actorName: string | null; action: string; target: string | null; detail: string | null }

/** Database storage behind the in-memory cache (the cache stays the source for reads). */
export interface DatabasePersistence {
  load(): Promise<Complaint[]>;
  save(item: Complaint): Promise<void>;
  /** Optional: upsert several complaints in one transaction. */
  saveMany?(items: Complaint[]): Promise<void>;
  /** Optional: directory (users and category rules) storage. */
  loadDirectory?(): Promise<DirectorySnapshot | null>;
  saveDirectory?(snapshot: DirectorySnapshot): Promise<void>;
  /** Optional: append-only action journal. */
  appendAudit?(entry: AuditEntry): Promise<void>;
  loadAudit?(limit: number): Promise<AuditEntry[]>;
  close(): Promise<void>;
}

/** jsonb has no U+0000 and no unpaired surrogates: such a character is stored as U+FFFD, the replacement character. */
function jsonb(value: unknown): string {
  return JSON.stringify(value, (_key, entry: unknown) => typeof entry === 'string' ? entry.replace(/[\0\p{Surrogate}]/gu, '\uFFFD') : entry);
}

/** Postgres (Neon, Render, local): one JSONB row per complaint. */
export async function createPgPersistence(connectionString: string): Promise<DatabasePersistence> {
  const pool = new pg.Pool({
    connectionString,
    max: 3,
    // Neon and most hosted Postgres require TLS; local docker Postgres does not.
    // rejectUnauthorized:false: traffic is encrypted, but the server certificate is not
    // checked against a CA, so any provider works without shipping a CA bundle. This leaves
    // room for a man-in-the-middle; to close it pin the provider's CA (ssl: { ca }) or use
    // sslmode=verify-full. See infra/ENV.md (DATABASE_URL).
    // Covered by api/test/pg-persistence.test.mjs.
    ssl: /sslmode=disable|localhost|127\.0\.0\.1/.test(connectionString) ? false : { rejectUnauthorized: false },
    connectionTimeoutMillis: 15_000,
  });
  // The server may close a connection nobody is using (restart, failover, a hosted database going to sleep).
  // The pool drops it and opens a new one for the next query; without a listener the event would end the process.
  pool.on('error', error => console.error(JSON.stringify({ level: 'error', code: 'DATABASE_CONNECTION_CLOSED',
    errorCode: (error as { code?: string }).code ?? 'UNKNOWN', reason: error.message })));
  await pool.query(`CREATE TABLE IF NOT EXISTS complaints (
    id text PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())`);
  await pool.query(`CREATE TABLE IF NOT EXISTS app_state (
    key text PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())`);
  await pool.query(`CREATE TABLE IF NOT EXISTS audit_log (
    seq bigserial PRIMARY KEY, id text NOT NULL, at timestamptz NOT NULL, data jsonb NOT NULL)`);
  return {
    async appendAudit(entry) {
      await pool.query('INSERT INTO audit_log (id, at, data) VALUES ($1, $2, $3::jsonb)', [entry.id, entry.at, jsonb(entry)]);
    },
    async loadAudit(limit) {
      const { rows } = await pool.query<{ data: AuditEntry }>('SELECT data FROM audit_log ORDER BY seq DESC LIMIT $1', [limit]);
      return rows.map(row => row.data).reverse();
    },
    async loadDirectory() {
      const { rows } = await pool.query<{ data: DirectorySnapshot }>(`SELECT data FROM app_state WHERE key = 'directory'`);
      return rows[0]?.data ?? null;
    },
    async saveDirectory(snapshot) {
      await pool.query(
        `INSERT INTO app_state (key, data) VALUES ('directory', $1::jsonb)
         ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
        [jsonb(snapshot)],
      );
    },
    async load() {
      const { rows } = await pool.query<{ data: Complaint }>('SELECT data FROM complaints');
      return rows.map(row => row.data);
    },
    async save(item) {
      await pool.query(
        `INSERT INTO complaints (id, data) VALUES ($1, $2::jsonb)
         ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
        [item.id, jsonb(item)],
      );
    },
    async saveMany(items) {
      const client = await pool.connect();
      // The pool listens only to idle connections. A connection lost in the middle of the group also fails the running
      // query, so the caller gets the error there; without a listener the event would end the process.
      const ignore = () => undefined;
      client.on('error', ignore);
      let failure: Error | undefined;
      try {
        await client.query('BEGIN');
        for (const item of items) {
          await client.query(
            `INSERT INTO complaints (id, data) VALUES ($1, $2::jsonb)
             ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
            [item.id, jsonb(item)],
          );
        }
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        failure = error as Error;
        throw error;
      } finally {
        // After a failure the pool closes this connection and opens a new one for the next query.
        client.release(failure);
        client.removeListener('error', ignore);
      }
    },
    close: () => pool.end(),
  };
}
