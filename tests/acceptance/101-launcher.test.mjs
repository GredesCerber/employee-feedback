// #101, #186: запуск одной командой (npm start): план, флаги, хранение данных, первый администратор, раздача сайта.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createWebServer } from '../../infra/serve-web.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
// Пустые значения вместо удаления: run.mjs читает корневой .env, а уже заданные переменные он не перекрывает.
const cleanEnv = (extra = {}) => ({ ...process.env, PERSIST_FILE: '', DATABASE_URL: '', ADMIN_PASSWORD: '', ...extra });
const run = (args, env) => spawnSync(process.execPath, ['infra/run.mjs', ...args], { cwd: root, encoding: 'utf8', env: cleanEnv(env) });
const plan = (args, env) => {
  const result = run(['--dry-run', ...args], env);
  assert.equal(result.status, 0, result.stderr);
  return { ...JSON.parse(result.stdout), stdout: result.stdout };
};
function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'ef-run-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('#101 dry run describes installation, builds, separate ports and proxy without executing', () => {
  const result = plan(['--api-port', '43121', '--web-port', '43122']);
  assert.equal(result.apiPort, 43121); assert.equal(result.webPort, 43122);
  assert.ok(result.commands.some(command => command.args.includes('build')));
  assert.ok(result.commands.every(command => command.shell === false && Array.isArray(command.args)));
  assert.equal(result.webEnv.LOCAL_API_PORT, '43121');
  assert.equal(result.webBuildEnv.VITE_API_BASE_URL, '/api');
  assert.ok(!plan(['--no-install']).commands.some(command => command.args.includes('ci')));
});

test('#101 help documents every flag; invalid and removed flags fail clearly', () => {
  const help = run(['--help']);
  assert.equal(help.status, 0);
  for (const text of ['--api-port', '--web-port', '--no-install', '--dry-run', 'PERSIST_FILE', 'ADMIN_PASSWORD']) assert.ok(help.stdout.includes(text), text);
  for (const args of [['--api-port', 'bad'], ['--web-port', '70000'], ['--unknown'], ['--seed-reset'], ['--api-port', '4000', '--web-port', '4000']]) {
    assert.notEqual(run(args).status, 0, args.join(' '));
  }
});

test('data is kept in a file by default, PERSIST_FILE and DATABASE_URL take precedence', t => {
  const dir = tempDir(t);
  assert.match(plan([]).apiEnv.PERSIST_FILE, /[\\/]data[\\/]feedback\.json$/);
  assert.equal(plan([], { PERSIST_FILE: join(dir, 'own.json') }).apiEnv.PERSIST_FILE, join(dir, 'own.json'));
  const database = plan([], { DATABASE_URL: 'postgres://user:secret-101@localhost/db' });
  assert.equal('PERSIST_FILE' in database.apiEnv, false);
  assert.equal(database.generatesAdminPassword, false, 'с базой пароль задаёт ADMIN_PASSWORD');
  assert.ok(!database.stdout.includes('secret-101'), 'строка подключения не печатается');
});

test('a password is generated only for a new data file and only without ADMIN_PASSWORD', t => {
  const file = join(tempDir(t), 'feedback.json');
  assert.equal(plan([], { PERSIST_FILE: file }).generatesAdminPassword, true);
  const own = plan([], { PERSIST_FILE: file, ADMIN_PASSWORD: 'Own-password-101' });
  assert.equal(own.generatesAdminPassword, false);
  assert.ok(!own.stdout.includes('Own-password-101'), 'пароль не печатается');
  writeFileSync(`${file}.directory.json`, '{}');
  assert.equal(plan([], { PERSIST_FILE: file }).generatesAdminPassword, false, 'пользователи уже есть');
});

async function startApi(t, env) {
  const probe = createServer(); probe.listen(0, '127.0.0.1'); await once(probe, 'listening');
  const { port } = probe.address(); await new Promise(done => probe.close(done));
  const child = spawn(process.execPath, ['api/dist/server.js'], { cwd: root, env: cleanEnv({ HOST: '127.0.0.1', PORT: String(port), WEB_ROOT: join(tmpdir(), 'ef-no-web'), ...env }), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let output = ''; for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output += chunk; });
  const stop = async () => { if (child.exitCode !== null || child.signalCode !== null) return; child.kill('SIGTERM'); await once(child, 'close'); };
  t.after(stop);
  const base = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 100 && child.exitCode === null; attempt++) {
    try { if ((await fetch(`${base}/health`)).ok) break; } catch { /* старт */ }
    await new Promise(done => setTimeout(done, 100));
  }
  const login = async password => fetch(`${base}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login: 'admin-1', password }) });
  return { base, login, stop, child, output: () => output };
}

test('real server: ADMIN_PASSWORD creates the administrator once, the account survives a restart without it', async t => {
  const PERSIST_FILE = join(tempDir(t), 'feedback.json');
  const first = await startApi(t, { PERSIST_FILE, ADMIN_PASSWORD: 'First-password-1' });
  const signedIn = await first.login('First-password-1');
  assert.equal(signedIn.status, 200, first.output());
  const { token } = await signedIn.json();
  const list = await fetch(`${first.base}/complaints`, { headers: { authorization: `Bearer ${token}` } });
  assert.equal((await list.json()).total, 0, 'новая установка пустая');
  assert.ok(!first.output().includes('First-password-1'), 'пароль не попадает в журнал');
  await first.stop();
  assert.ok(existsSync(`${PERSIST_FILE}.directory.json`));
  assert.ok(!readFileSync(`${PERSIST_FILE}.directory.json`, 'utf8').includes('First-password-1'), 'на диске только хеш');

  const second = await startApi(t, { PERSIST_FILE, ADMIN_PASSWORD: 'Other-password-2' });
  assert.equal((await second.login('Other-password-2')).status, 401, 'переменная не меняет пароль');
  assert.equal((await second.login('First-password-1')).status, 200);
});

test('real server: without an administrator it warns, with a short password it does not start', async t => {
  const dir = tempDir(t);
  const open = await startApi(t, { PERSIST_FILE: join(dir, 'a.json') });
  assert.match(open.output(), /no_admin/);
  const short = await startApi(t, { PERSIST_FILE: join(dir, 'b.json'), ADMIN_PASSWORD: 'short' });
  assert.notEqual(short.child.exitCode, 0);
  assert.notEqual(short.child.exitCode, null, 'процесс завершился');
  assert.match(short.output(), /ADMIN_PASSWORD must be/);
});

test('a busy port is reported before anything is built or created', async t => {
  const busy = createServer(); busy.listen(0, '127.0.0.1'); await once(busy, 'listening');
  t.after(() => busy.close());
  const port = String(busy.address().port);
  const file = join(tempDir(t), 'feedback.json');
  for (const flag of ['--api-port', '--web-port']) {
    const child = spawn(process.execPath, ['infra/run.mjs', '--no-install', flag, port], { cwd: root, env: cleanEnv({ PERSIST_FILE: file }), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let output = ''; for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output += chunk; });
    const [code] = await once(child, 'close');
    assert.equal(code, 1, output);
    assert.match(output, new RegExp(`Порт ${port} занят`));
  }
  assert.ok(!existsSync(`${file}.directory.json`), 'администратор не создан');
});

test('#101 built web serves SPA and proxies to the selected API; closing releases ports', async t => {
  const directory = tempDir(t);
  writeFileSync(join(directory, 'index.html'), '<html>app shell</html>');
  const api = createServer((request, response) => response.end(JSON.stringify({ status: 'ok', url: request.url })));
  await new Promise(resolve => api.listen(0, '127.0.0.1', resolve));
  t.after(() => api.close());
  const web = createWebServer({ directory, apiPort: api.address().port });
  await new Promise(resolve => web.listen(0, '127.0.0.1', resolve));
  t.after(() => web.close());
  const port = web.address().port;
  const base = `http://127.0.0.1:${port}`;
  assert.match(await (await fetch(`${base}/complaints/abc`)).text(), /app shell/);
  assert.deepEqual(await (await fetch(`${base}/api/health`)).json(), { status: 'ok', url: '/health' });
  assert.equal((await fetch(`${base}/apiary`)).status, 200);
  await new Promise(resolve => web.close(resolve));
  const replacement = createServer();
  await new Promise((resolve, reject) => replacement.once('error', reject).listen(port, '127.0.0.1', resolve));
  await new Promise(resolve => replacement.close(resolve));
});
