// The real PostgreSQL check must not disappear from CI unnoticed: without a database it fails there, never skips.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const file = fileURLToPath(new URL('./pg-persistence-real.test.mjs', import.meta.url));

function runRealTest(extra) {
  const env = { ...process.env, ...extra };
  // NODE_TEST_CONTEXT would make the child report to this runner instead of its own output.
  for (const name of ['NODE_TEST_CONTEXT', ...Object.keys(extra)]) if (extra[name] === undefined) delete env[name];
  const child = spawnSync(process.execPath, ['--test', '--test-reporter=tap', file], { env, encoding: 'utf8', timeout: 60_000 });
  return { status: child.status, output: child.stdout + child.stderr };
}

test('CI without TEST_DATABASE_URL: the real PostgreSQL test fails with a clear reason', () => {
  const { status, output } = runRealTest({ CI: 'true', TEST_DATABASE_URL: undefined });
  assert.notEqual(status, 0, output);
  assert.match(output, /TEST_DATABASE_URL is not set, but CI requires/);
  assert.doesNotMatch(output, /# SKIP/);
});

test('an unreachable database: the real PostgreSQL test fails with a clear reason', () => {
  // Port 1 on this computer: the connection is refused at once.
  const { status, output } = runRealTest({ TEST_DATABASE_URL: 'postgres://postgres@127.0.0.1:1/postgres' });
  assert.notEqual(status, 0, output);
  assert.match(output, /PostgreSQL from TEST_DATABASE_URL is not reachable/);
});

test('a local run without a database is skipped with an explanation', () => {
  const { status, output } = runRealTest({ CI: undefined, TEST_DATABASE_URL: undefined });
  assert.equal(status, 0, output);
  assert.match(output, /# SKIP TEST_DATABASE_URL is not set/);
});
