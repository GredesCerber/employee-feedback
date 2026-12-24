// API для браузерных тестов и снимков экрана: синтетические данные из tests/fixtures во временном файле.
// Требует собранного api/dist. E2E_LANG и E2E_RELATIVE_DATES нужны снимкам экрана (infra/screenshots/capture.mjs).
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ComplaintStore } from '../../api/dist/store.js';
import { dataset } from '../fixtures/dataset.mjs';
import { logins, PASSWORD } from './accounts.mjs';

const directory = mkdtempSync(join(tmpdir(), 'ef-e2e-'));
process.once('exit', () => rmSync(directory, { recursive: true, force: true }));
const file = join(directory, 'feedback.json');
const store = new ComplaintStore(file, undefined, dataset({ relative: process.env.E2E_RELATIVE_DATES === '1', lang: process.env.E2E_LANG === 'en' ? 'en' : 'ru' }));
store.saveInitial();
for (const login of Object.values(logins)) store.setPassword(login, PASSWORD);

process.env.PERSIST_FILE = file;
delete process.env.DATABASE_URL;
await import('../../api/dist/server.js');
