// #459: only password sessions identify a user; the former ways around the password do nothing.
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp, buildHostedApp, bearer } from '../fixtures/api.mjs';

const NAMES = ['NODE_ENV', 'HOST', 'PERSIST_FILE', 'RATE_LIMIT_MAX', 'RATE_LIMIT_WINDOW_S', 'CORS_ORIGINS'];
function env(t, values) {
  const previous = Object.fromEntries(NAMES.map(name => [name, process.env[name]]));
  const apply = source => {
    for (const name of NAMES) source[name] === undefined ? delete process.env[name] : process.env[name] = source[name];
  };
  apply(values);
  t.after(() => apply(previous));
}
const as = id => ({ authorization: bearer(id) });
const payload = { type: 'problem', categoryId: 'cross_department', description: 'Проверка входа по паролю.' };
const login = (app, id, password) => app.inject({ method: 'POST', url: '/auth/login', payload: { login: id, password } });
/** A real account: the password is stored by the test, the way an administrator would set it. */
async function session(app, id) {
  app.store.setPassword(id, 'Stored-password-459');
  const response = await login(app, id, 'Stored-password-459');
  assert.equal(response.statusCode, 200, response.body);
  return { authorization: `Bearer ${response.json().token}` };
}

for (const NODE_ENV of [undefined, 'production']) {
  for (const HOST of [undefined, '127.0.0.1', 'localhost', '::1', '0.0.0.0', '::', '192.168.1.10', '']) {
    test(`#459 X-Demo-User and the former shared password are refused (NODE_ENV=${NODE_ENV ?? 'unset'}, HOST="${HOST ?? 'unset'}")`, async t => {
      env(t, { NODE_ENV, HOST });
      const app = await buildHostedApp();
      t.after(() => app.close());
      const before = app.store.list();
      const header = id => ({ 'x-demo-user': id });
      assert.equal((await app.inject({ url: '/session', headers: header('admin-1') })).statusCode, 401);
      assert.equal((await app.inject({ method: 'POST', url: '/complaints', headers: header('employee-1'), payload })).statusCode, 401);
      assert.deepEqual(app.store.list(), before);
      // An account without a password cannot sign in at all, and one with a password takes only its own.
      assert.equal((await login(app, 'admin-1', 'demo1234')).statusCode, 401);
      const admin = await session(app, 'admin-1');
      assert.equal((await login(app, 'admin-1', 'demo1234')).statusCode, 401);
      assert.equal((await app.inject({ url: '/session', headers: admin })).json().id, 'admin-1');
    });
  }
}

test('#459 the former simulator header has no effect', async t => {
  env(t, {});
  const app = buildApp();
  t.after(() => app.close());
  const headers = { ...await session(app, 'employee-1'), 'x-demo-source': 'simulator' };
  const created = await app.inject({ method: 'POST', url: '/complaints', headers, payload });
  assert.equal(created.statusCode, 201, created.body);
  assert.ok(!('simulated' in created.json()));
  assert.ok(created.json().history.every(event => !('simulated' in event)));
  assert.ok(!('simulated' in app.store.get(created.json().id)));
});

for (const [route, url, payload] of [['POST', '/complaints/suggest-category', { text: 'printer' }], ['GET', '/summary/digest']]) {
  test(`#459 ${url} is rate limited like a write`, async t => {
    env(t, { NODE_ENV: 'development', RATE_LIMIT_MAX: '2', RATE_LIMIT_WINDOW_S: '60' });
    const app = buildApp();
    t.after(() => app.close());
    const call = (method = route, user = 'manager-1') => app.inject({ method, url, payload, headers: as(user) });
    assert.equal((await call()).statusCode, 200);
    // HEAD runs the handler of GET and shares its window.
    assert.equal((await call(route === 'GET' ? 'HEAD' : route)).statusCode, 200);
    const blocked = await call();
    assert.equal(blocked.statusCode, 429);
    assert.equal(blocked.json().code, 'RATE_LIMITED');
    assert.ok(Number(blocked.headers['retry-after']) > 0);
    // Each known user has a window of their own, so one caller cannot use up everyone's.
    assert.equal((await call(route, 'admin-1')).statusCode, 200);
    // Unknown identities share the window of the client address.
    assert.equal((await call(route, 'nobody-1')).statusCode, 401);
    assert.equal((await call(route, 'nobody-2')).statusCode, 401);
    assert.equal((await call(route, 'nobody-3')).statusCode, 429);
    assert.equal((await app.inject({ url: '/complaints', headers: as('manager-1') })).statusCode, 200);
  });
}

test('#459 a browser on another allowed origin may send the session token', async t => {
  env(t, { CORS_ORIGINS: 'http://a.test' });
  const app = buildApp();
  t.after(() => app.close());
  const response = await app.inject({ method: 'OPTIONS', url: '/complaints', headers: {
    origin: 'http://a.test', 'access-control-request-method': 'GET', 'access-control-request-headers': 'authorization',
  } });
  assert.equal(response.statusCode, 204);
  assert.ok(response.headers['access-control-allow-headers'].toLowerCase().split(/\s*,\s*/).includes('authorization'));
});

test('#459 password sessions have their own write quota', async t => {
  env(t, { NODE_ENV: 'development', RATE_LIMIT_MAX: '5', RATE_LIMIT_WINDOW_S: '60' });
  const app = buildApp();
  t.after(() => app.close());
  const first = await session(app, 'employee-1');
  const second = await session(app, 'employee-2');
  const write = headers => app.inject({ method: 'POST', url: '/complaints', headers, payload });
  for (let i = 0; i < 5; i++) assert.equal((await write(first)).statusCode, 201);
  assert.equal((await write(first)).statusCode, 429);
  assert.equal((await write(second)).statusCode, 201);
});
