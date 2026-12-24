import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, delimiter, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';

const root = fileURLToPath(new URL('../', import.meta.url));
// Локальный .env (он в .gitignore) подхватывается без dotenv; уже заданные переменные сильнее.
try { process.loadEnvFile(join(root, '.env')); } catch { /* файла .env нет */ }
const help = `Запуск: npm start -- [флаги]
Node >=22.12.0; Docker не нужен.
--api-port N   Порт API (по умолчанию свободный)
--web-port N   Порт веба (по умолчанию свободный)
--no-install   Не устанавливать отсутствующие зависимости
--dry-run      Показать JSON-план без установки, сборки и запуска
--help         Эта справка
Данные хранятся в data/feedback.json; другой файл — PERSIST_FILE, база PostgreSQL — DATABASE_URL.
При первом запуске создаётся администратор: пароль берётся из ADMIN_PASSWORD или придумывается и печатается один раз.
Ctrl+C останавливает оба сервера.`;
const options = {};
try {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (['--api-port', '--web-port'].includes(flag)) {
      const value = args[++i];
      if (!/^\d+$/.test(value ?? '') || Number(value) < 1 || Number(value) > 65535) throw new Error(`Некорректный порт: ${value}`);
      options[flag] = Number(value);
    } else if (['--no-install', '--dry-run', '--help'].includes(flag)) options[flag] = true;
    else throw new Error(`Неизвестный флаг: ${flag}`);
  }
  if (options['--help']) { console.log(help); process.exit(0); }
  if (options['--api-port'] && options['--api-port'] === options['--web-port']) throw new Error('API и веб требуют разных портов.');
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 12)) throw new Error('Нужен Node >=22.12.0.');
  await main();
} catch (error) { console.error(error.message); process.exitCode = 1; }

function npmCli() {
  const candidates = [process.env.npm_execpath,
    join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'),
    join(dirname(process.execPath), '../lib/node_modules/npm/bin/npm-cli.js'),
    ...String(process.env.PATH ?? '').split(delimiter).flatMap(path => [join(path, 'node_modules/npm/bin/npm-cli.js'), join(path, '../lib/node_modules/npm/bin/npm-cli.js')])];
  const found = candidates.find(path => path && path.endsWith('.js') && existsSync(path));
  if (!found && !options['--dry-run']) throw new Error('npm-cli.js не найден. Установите Node вместе с npm.');
  return found ?? '<npm-cli.js from Node installation>';
}
/**
 * Где хранить данные и нужен ли пароль первого администратора.
 * Пароль придумывается только для новой папки данных: рядом с файлом ещё нет списка пользователей.
 */
function storage(env) {
  if (env.DATABASE_URL) return {};
  const file = env.PERSIST_FILE || join(root, 'data', 'feedback.json');
  const fresh = !existsSync(`${file}.directory.json`);
  return { dataFile: file, adminPassword: fresh && !env.ADMIN_PASSWORD ? randomBytes(9).toString('base64url') : undefined };
}
async function freePort() {
  const server = createServer(); server.listen(0, '127.0.0.1');
  await once(server, 'listening'); const port = server.address().port;
  await new Promise(resolveClose => server.close(resolveClose)); return port;
}
async function assertFree(port) {
  const server = createServer(); server.listen(port, '127.0.0.1');
  try { await once(server, 'listening'); } catch { throw new Error(`Порт ${port} занят. Укажите другой или остановите программу, которая его использует.`); }
  await new Promise(resolveClose => server.close(resolveClose));
}
async function main() {
  const apiPort = options['--api-port'] ?? (options['--dry-run'] ? 3000 : await freePort());
  let webPort = options['--web-port'] ?? (options['--dry-run'] ? 5173 : await freePort());
  if (!options['--dry-run']) for (const port of [options['--api-port'], options['--web-port']]) if (port) await assertFree(port);
  while (webPort === apiPort && !options['--web-port']) webPort = options['--dry-run'] ? apiPort + 1 : await freePort();
  if (webPort === apiPort) throw new Error('API и веб требуют разных портов.');
  const { dataFile, adminPassword } = storage(process.env);
  const apiEnv = { HOST: '127.0.0.1', PORT: String(apiPort), ...(dataFile ? { PERSIST_FILE: dataFile } : {}) };
  const webEnv = { LOCAL_API_PORT: String(apiPort), LOCAL_WEB_PORT: String(webPort) };
  const webBuildEnv = { VITE_API_BASE_URL: '/api' };
  const npm = npmCli();
  const commands = [];
  for (const folder of ['api', 'web']) {
    if (!options['--no-install'] && !existsSync(join(root, folder, 'node_modules'))) commands.push({ cmd: process.execPath, args: [npm, '--prefix', folder, 'ci', '--no-audit', '--no-fund'], shell: false });
    commands.push({ cmd: process.execPath, args: [npm, '--prefix', folder, 'run', 'build'], shell: false, env: folder === 'web' ? webBuildEnv : {} });
  }
  const servers = [
    { cmd: process.execPath, args: ['api/dist/server.js'], shell: false, env: apiEnv },
    { cmd: process.execPath, args: ['infra/serve-web.mjs'], shell: false, env: webEnv },
  ];
  if (options['--dry-run']) { console.log(JSON.stringify({ apiPort, webPort, apiEnv, generatesAdminPassword: Boolean(adminPassword), webEnv, webBuildEnv, commands: [...commands, ...servers] }, null, 2)); return; }
  if (adminPassword) servers[0].env = { ...apiEnv, ADMIN_PASSWORD: adminPassword };
  // Пароль показывается, как только учётная запись сохранена, даже если запуск дальше не удался: второй раз его узнать негде.
  let announced = false;
  function announceAdmin() {
    if (announced || !adminPassword || !existsSync(`${dataFile}.directory.json`)) return;
    announced = true;
    console.log(`\nСоздан первый администратор. Запишите: пароль больше не покажется.\n  логин:  admin-1\n  пароль: ${adminPassword}`);
  }
  const children = new Set(); let stopping = false;
  async function stop() {
    if (stopping) return; stopping = true;
    const active = [...children];
    for (const child of active) child.kill('SIGTERM');
    await Promise.all(active.map(child => new Promise(resolveStop => {
      if (child.exitCode !== null || child.signalCode !== null) return resolveStop();
      const timer = setTimeout(() => child.kill('SIGKILL'), 3000);
      child.once('close', () => { clearTimeout(timer); resolveStop(); });
    })));
  }
  const signal = () => { void stop(); };
  process.once('SIGINT', signal); process.once('SIGTERM', signal);
  function start(command) {
    const child = spawn(command.cmd, command.args, { cwd: root, env: { ...process.env, ...command.env }, shell: false, windowsHide: true, stdio: 'inherit' });
    children.add(child); child.once('close', () => children.delete(child)); return child;
  }
  try {
    for (const command of commands) {
      if (stopping) return;
      const child = start(command); const [code] = await once(child, 'close');
      if (code !== 0) throw new Error(`Команда завершилась с кодом ${code}: ${command.args.slice(1).join(' ')}`);
    }
    if (stopping) return;
    // Сначала API: он создаёт администратора, и пароль показан раньше, чем что-то может пойти не так с сайтом.
    const live = [];
    for (const [server, url] of [[servers[0], `http://127.0.0.1:${apiPort}/health`], [servers[1], `http://127.0.0.1:${webPort}/api/health`]]) {
      const child = start(server); live.push(child);
      child.once('error', error => { console.error(error.message); process.exitCode = 1; void stop(); });
      child.once('close', () => { if (!stopping) { console.error('Сервер завершился; останавливаю всё.'); process.exitCode = 1; void stop(); } });
      let ready = false;
      for (const deadline = Date.now() + 60_000; Date.now() < deadline && !stopping;) {
        try { ready = (await fetch(url, { signal: AbortSignal.timeout(500) })).ok; } catch { /* startup retry */ }
        if (ready) break;
        await new Promise(resolveWait => setTimeout(resolveWait, 200));
      }
      if (!ready) throw new Error(stopping ? 'Запуск остановлен.' : `Сервис не готов: ${url}`);
      announceAdmin();
    }
    console.log(`\nПриложение: http://127.0.0.1:${webPort}\nAPI: http://127.0.0.1:${apiPort}/health\nCtrl+C — остановить оба сервера.`);
    await Promise.all(live.map(child => child.exitCode !== null || child.signalCode !== null ? Promise.resolve() : once(child, 'close')));
  } finally {
    await stop(); announceAdmin(); process.removeListener('SIGINT', signal); process.removeListener('SIGTERM', signal);
  }
}
