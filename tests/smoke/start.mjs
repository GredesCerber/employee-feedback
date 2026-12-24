// Первый запуск глазами нового пользователя: npm start в пустой папке данных, вход с напечатанным паролем, повторный запуск.
// Отдельный шаг CI, а не приёмочный тест: запуск собирает api/dist и web/dist, которые параллельно читают другие тесты.
// Локально: node tests/smoke/start.mjs
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'ef-start-'));
const env = { ...process.env, PERSIST_FILE: join(dir, 'feedback.json'), DATABASE_URL: '', ADMIN_PASSWORD: '' };

function launch(...args) {
  const child = spawn(process.execPath, ['infra/run.mjs', ...args], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let output = ''; for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output += chunk; });
  const closed = once(child, 'close');
  return {
    output: () => output, closed,
    async until(pattern, seconds = 180) {
      for (let i = 0; i < seconds * 5; i++) {
        const match = pattern.exec(output);
        if (match) return match;
        if (child.exitCode !== null) break;
        await new Promise(done => setTimeout(done, 200));
      }
      throw new Error(`не дождались ${pattern}:\n${output}`);
    },
    async stop() {
      if (child.exitCode !== null || child.signalCode !== null) return;
      // В Windows сигнал убивает только сам процесс, поэтому дерево закрывает taskkill.
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f']); else child.kill('SIGINT');
      await closed;
    },
  };
}
const login = (base, password) => fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login: 'admin-1', password }) });
const address = /Приложение: (http:\/\/127\.0\.0\.1:\d+)/;
const printed = /пароль: (\S+)/;

const runs = [];
try {
  // Порт сайта занимают, пока API уже поднимается: запуск не удаётся, но пароль созданного администратора показан.
  const web = createServer(socket => socket.destroy()); web.listen(0, '127.0.0.1'); await once(web, 'listening');
  const { port } = web.address(); await new Promise(done => web.close(done));
  const failed = launch('--no-install', '--web-port', String(port)); runs.push(failed);
  await failed.until(/vite|building/i);
  web.listen(port, '127.0.0.1'); await once(web, 'listening');
  await failed.closed;
  await new Promise(done => web.close(done));
  const password = printed.exec(failed.output())?.[1];
  assert.ok(password, `пароль не показан при неудачном запуске:\n${failed.output()}`);

  const next = launch('--no-install'); runs.push(next);
  const [, base] = await next.until(address);
  assert.doesNotMatch(next.output(), printed, 'второй раз пароль не придумывается');
  assert.match(await (await fetch(base)).text(), /<div id="root">/);
  const response = await login(base, password);
  assert.equal(response.status, 200, 'вход с напечатанным паролем');
  const { token } = await response.json();
  const list = await (await fetch(`${base}/api/complaints`, { headers: { authorization: `Bearer ${token}` } })).json();
  assert.equal(list.total, 0, 'новая установка пустая');
  assert.equal((await login(base, 'wrong-password')).status, 401);
  console.log('PASS: первый запуск, пароль администратора и повторный запуск работают.');
} finally {
  for (const run of runs) await run.stop();
  rmSync(dir, { recursive: true, force: true });
}
