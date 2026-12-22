// #459: демо-удобства (выбор личности без пароля, пароль demo1234, сброс) включены только в режиме демо.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildApp, buildHostedApp } from '../../api/dist/app.js';
import { startDemoBot } from '../../api/dist/demo-bot.js';

const NAMES = ['DEMO_MODE', 'NODE_ENV', 'HOST', 'PERSIST_FILE', 'RATE_LIMIT_MAX', 'RATE_LIMIT_WINDOW_S',
  'DEMO_RESET_ENABLED', 'DEMO_SIMULATION_ENABLED', 'DEMO_BOT_ENABLED', 'CORS_ORIGINS'];
function env(t, values) {
  const previous = Object.fromEntries(NAMES.map(name => [name, process.env[name]]));
  const apply = source => {
    for (const name of NAMES) source[name] === undefined ? delete process.env[name] : process.env[name] = source[name];
  };
  apply(values);
  t.after(() => apply(previous));
}
async function hosted(t, values) {
  env(t, values);
  const app = await buildHostedApp();
  t.after(() => app.close());
  return app;
}
const as = id => ({ 'x-demo-user': id });
const payload = { type: 'problem', categoryId: 'cross_department', description: 'Проверка режима демо.' };
const login = (app, id, password) => app.inject({ method: 'POST', url: '/auth/login', payload: { login: id, password } });
/** A real account: the password is stored by the test, the way an administrator would set it. */
async function bearer(app, id) {
  app.store.setPassword(id, 'Stored-password-459');
  const response = await login(app, id, 'Stored-password-459');
  assert.equal(response.statusCode, 200, response.body);
  return { authorization: `Bearer ${response.json().token}` };
}

async function assertDemoOff(app) {
  assert.equal((await app.inject({ url: '/session', headers: as('admin-1') })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: '/complaints', headers: as('employee-1'), payload })).statusCode, 401);
  assert.equal((await login(app, 'admin-1', 'demo1234')).statusCode, 401);
  const accounts = await app.inject({ url: '/demo-accounts' });
  assert.equal(accounts.statusCode, 200);
  assert.deepEqual(accounts.json().items, []);
  assert.equal(accounts.json().demoMode, false);
  const admin = await bearer(app, 'admin-1');
  assert.equal((await app.inject({ url: '/session', headers: admin })).statusCode, 200);
  assert.equal((await app.inject({ method: 'POST', url: '/demo/reset', headers: admin })).statusCode, 404);
}
async function assertDemoOn(app) {
  assert.equal((await app.inject({ url: '/session', headers: as('admin-1') })).statusCode, 200);
  assert.equal((await login(app, 'manager-1', 'demo1234')).statusCode, 200);
  assert.ok((await app.inject({ url: '/demo-accounts' })).json().items.length > 0);
  assert.equal((await app.inject({ method: 'POST', url: '/demo/reset', headers: as('admin-1') })).statusCode, 200);
}

test('#459 production without DEMO_MODE refuses demo identity, demo password and reset', async t => {
  await assertDemoOff(await hosted(t, { NODE_ENV: 'production' }));
});

for (const host of ['0.0.0.0', '::', '192.168.1.10', '']) {
  test(`#459 listening beyond localhost (HOST="${host}") turns demo mode off by default`, async t => {
    await assertDemoOff(await hosted(t, { HOST: host }));
  });
}

for (const host of [undefined, '127.0.0.1', 'localhost', '::1']) {
  test(`#459 a local run (HOST=${host ?? 'unset'}) keeps the demo`, async t => {
    await assertDemoOn(await hosted(t, { HOST: host }));
  });
}

test('#459 DEMO_MODE=true keeps the demo in production on any interface', async t => {
  await assertDemoOn(await hosted(t, { DEMO_MODE: 'true', NODE_ENV: 'production', HOST: '0.0.0.0' }));
});

test('#459 DEMO_MODE=false turns the demo off for a local run and for buildApp', async t => {
  await assertDemoOff(await hosted(t, { DEMO_MODE: 'false' }));
  const embedded = buildApp();
  t.after(() => embedded.close());
  await assertDemoOff(embedded);
});

test('#459 an unknown DEMO_MODE value is a startup error', async t => {
  env(t, { DEMO_MODE: 'yes' });
  assert.throws(() => buildApp(), /DEMO_MODE/);
});

test('#459 the simulator marker is ignored when demo mode is off', async t => {
  const app = await hosted(t, { DEMO_MODE: 'false', DEMO_SIMULATION_ENABLED: 'true' });
  const headers = { ...await bearer(app, 'employee-1'), 'x-demo-source': 'simulator' };
  const created = await app.inject({ method: 'POST', url: '/complaints', headers, payload });
  assert.equal(created.statusCode, 201, created.body);
  assert.equal(created.json().simulated, false);
});

test('#459 the demo bot does not start when demo mode is off', async t => {
  const app = await hosted(t, { DEMO_MODE: 'false', DEMO_BOT_ENABLED: 'true' });
  startDemoBot(app, 1);
  assert.equal(process.env.DEMO_SIMULATION_ENABLED, undefined);
});

for (const url of ['/complaints/suggest-category?text=printer', '/summary/digest']) {
  test(`#459 ${url.split('?')[0]} is rate limited like a write`, async t => {
    env(t, { NODE_ENV: 'development', RATE_LIMIT_MAX: '2', RATE_LIMIT_WINDOW_S: '60' });
    const app = buildApp();
    t.after(() => app.close());
    const call = (method = 'GET', user = 'manager-1') => app.inject({ method, url, headers: as(user) });
    assert.equal((await call()).statusCode, 200);
    assert.equal((await call('HEAD')).statusCode, 200);
    const blocked = await call();
    assert.equal(blocked.statusCode, 429);
    assert.equal(blocked.json().code, 'RATE_LIMITED');
    assert.ok(Number(blocked.headers['retry-after']) > 0);
    // Each known user has a window of their own, so one caller cannot use up everyone's.
    assert.equal((await call('GET', 'admin-1')).statusCode, 200);
    // Made-up identities share the window of the client address.
    assert.equal((await call('GET', 'nobody-1')).statusCode, 401);
    assert.equal((await call('GET', 'nobody-2')).statusCode, 401);
    assert.equal((await call('GET', 'nobody-3')).statusCode, 429);
    assert.equal((await app.inject({ url: '/complaints', headers: as('manager-1') })).statusCode, 200);
  });
}

test('#459 a browser on another allowed origin may send the session token', async t => {
  env(t, { DEMO_MODE: 'false', CORS_ORIGINS: 'http://a.test' });
  const app = buildApp();
  t.after(() => app.close());
  const response = await app.inject({ method: 'OPTIONS', url: '/complaints', headers: {
    origin: 'http://a.test', 'access-control-request-method': 'GET', 'access-control-request-headers': 'authorization',
  } });
  assert.equal(response.statusCode, 204);
  assert.ok(response.headers['access-control-allow-headers'].toLowerCase().split(/\s*,\s*/).includes('authorization'));
});

test('#459 password sessions have their own write quota', async t => {
  env(t, { DEMO_MODE: 'false', NODE_ENV: 'development', RATE_LIMIT_MAX: '5', RATE_LIMIT_WINDOW_S: '60' });
  const app = buildApp();
  t.after(() => app.close());
  const first = await bearer(app, 'employee-1');
  const second = await bearer(app, 'employee-2');
  const write = headers => app.inject({ method: 'POST', url: '/complaints', headers, payload });
  for (let i = 0; i < 5; i++) assert.equal((await write(first)).statusCode, 201);
  assert.equal((await write(first)).statusCode, 429);
  assert.equal((await write(second)).statusCode, 201);
});

test('#459 docker compose publishes on localhost only and keeps the demo', () => {
  const compose = readFileSync(new URL('../../docker-compose.yml', import.meta.url), 'utf8');
  assert.match(compose, /- "127\.0\.0\.1:\$\{WEB_PORT:-8080\}:80"/);
  assert.match(compose, /DEMO_MODE: "\$\{DEMO_MODE:-true\}"/);
});
