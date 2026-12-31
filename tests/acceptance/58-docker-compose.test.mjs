// #58 Запуск и деплой: docker-compose и инструкция.
// Критерий 1: на машине с Docker `docker compose up` поднимает фронтенд и API, данные переживают перезапуск.
// Критерий 2: README с шагами запуска.
// Без Docker локально тест пропускается с пояснением. В CI (CI=true) пропуск запрещён: там Docker обязан быть, тест падает.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));

const dockerCheck = spawnSync('docker', ['compose', 'version'], { encoding: 'utf8', timeout: 30_000 });
const dockerAvailable = !dockerCheck.error && dockerCheck.status === 0;
const inCI = ['1', 'true'].includes(String(process.env.CI ?? '').toLowerCase());
const skipReason = dockerAvailable || inCI
  ? false
  : 'docker compose недоступен на этой машине: контейнерный запуск проверит GitHub CI';

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function compose(args, env) {
  return spawnSync('docker', ['compose', ...args], {
    cwd: root, encoding: 'utf8', timeout: 600_000, env: { ...process.env, ...env },
  });
}

async function waitFor(url, init, attempts = 60) {
  let last;
  for (let i = 0; i < attempts; i += 1) {
    try {
      const response = await fetch(url, init);
      if (response.ok) return response;
      last = `HTTP ${response.status}`;
    } catch (error) {
      last = error.message;
    }
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  throw new Error(`${url} не ответил: ${last}`);
}

test('#58 docker compose up поднимает фронтенд и API, данные переживают перезапуск', { timeout: 840_000, skip: skipReason }, async (t) => {
  assert.ok(dockerAvailable, 'в CI Docker обязателен: `docker compose version` не отработал, пропускать тест нельзя');
  const port = await freePort();
  const env = { COMPOSE_PROJECT_NAME: `ef-acceptance-${process.pid}`, WEB_PORT: String(port), ADMIN_PASSWORD: 'Compose-password-58' };
  t.after(() => compose(['down', '--volumes', '--remove-orphans'], env));

  const up = compose(['up', '--build', '--detach', '--wait'], env);
  assert.equal(up.status, 0, `docker compose up упал: ${up.error ?? ''}\n${up.stdout}\n${up.stderr}`);

  const base = `http://127.0.0.1:${port}`;

  const page = await waitFor(`${base}/`);
  assert.match(page.headers.get('content-type') ?? '', /text\/html/);
  assert.match(await page.text(), /<div id="root">/);

  const deepLink = await waitFor(`${base}/queue`);
  assert.match(await deepLink.text(), /<div id="root">/, 'маршрут приложения должен отдавать index.html');

  const health = await (await waitFor(`${base}/api/health`)).json();
  assert.equal(health.status, 'ok');

  const post = (path, body, token) => fetch(`${base}/api${path}`, { method: 'POST', body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) } });
  const signIn = async (login, password) => {
    const response = await post('/auth/login', { login, password });
    assert.equal(response.status, 200, `вход ${login}`);
    return (await response.json()).token;
  };
  assert.equal((await fetch(`${base}/api/complaints`)).status, 401, 'без входа данных не видно');
  const admin = await signIn('admin-1', 'Compose-password-58');
  const created = await post('/admin/users', { name: 'Сотрудник', role: 'employee', departmentId: 'sales', password: 'Employee-password-58' }, admin);
  assert.equal(created.status, 201);
  const { id } = await created.json();
  const employee = await signIn(id, 'Employee-password-58');
  assert.equal((await post('/complaints', { type: 'problem', categoryId: 'it', description: 'Проверка запуска в Docker.' }, employee)).status, 201);
  assert.equal((await fetch(`${base}/api/summary`, { headers: { authorization: `Bearer ${employee}` } })).status, 403, 'права проверяет сервер и внутри контейнера');

  const { ADMIN_PASSWORD: _first, ...later } = env;
  const restarted = compose(['up', '--detach', '--wait', '--force-recreate'], later);
  assert.equal(restarted.status, 0, `перезапуск упал: ${restarted.stdout}
${restarted.stderr}`);
  await waitFor(`${base}/api/health`);
  const own = await fetch(`${base}/api/complaints`, { headers: { authorization: `Bearer ${await signIn(id, 'Employee-password-58')}` } });
  assert.equal((await own.json()).total, 1, 'учётка и обращение пережили перезапуск');
});

test('#58 без ADMIN_PASSWORD команды docker compose работают: пароль нужен только первому запуску', { skip: skipReason }, () => {
  const result = compose(['config', '--quiet'], { ADMIN_PASSWORD: '' });
  assert.equal(result.status, 0, result.stderr);
});

test('#459 docker compose публикует сайт только на этом компьютере', () => {
  assert.match(readFileSync(new URL('../../docker-compose.yml', import.meta.url), 'utf8'), /- "127\.0\.0\.1:\$\{WEB_PORT:-8080\}:80"/);
});

test('#474 docker compose передаёт API все переменные из .env.example', () => {
  const read = name => readFileSync(new URL(`../../${name}`, import.meta.url), 'utf8');
  const names = [...read('.env.example').matchAll(/^([A-Z][A-Z0-9_]*)=/gm)].map(match => match[1]).filter(name => !name.startsWith('VITE_'));
  assert.ok(names.includes('GEMINI_API_KEY'), names.join());
  const compose = read('docker-compose.yml');
  for (const name of names) assert.ok(compose.includes(`${name}: "\${${name}:-}"`), `${name} не попадает в контейнер API`);
});

test('#58 README: шаги запуска и первый администратор', () => {
  const readme = readFileSync(new URL('../../infra/README.md', import.meta.url), 'utf8');
  for (const needle of ['npm start', 'docker compose up', 'ADMIN_PASSWORD', 'admin-1']) assert.ok(readme.includes(needle), needle);
});
