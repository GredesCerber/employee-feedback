// Browser tests start the real API: every AI key it can read must be blank there, or a developer's key would be spent.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../../', import.meta.url);

test('playwright.config.mjs blanks every AI provider key the API reads', () => {
  const ai = new URL('api/src/ai/', root);
  const source = readdirSync(ai).map(name => readFileSync(new URL(name, ai), 'utf8')).join('\n');
  const keys = [...new Set(source.match(/\b[A-Z]+_API_KEY\b/g))];
  assert.ok(keys.length >= 4, `keys found in api/src/ai: ${keys.join(', ')}`);
  const config = readFileSync(new URL('tests/e2e/playwright.config.mjs', root), 'utf8');
  for (const key of keys) assert.match(config, new RegExp(`${key}: ''`), `${key} is blank in e2e`);
});
