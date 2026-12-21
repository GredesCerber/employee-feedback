import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import translations from '../src/i18n/translations.json';

// #451: every Russian source string passed to t("...") must exist in the en and kk catalogs,
// otherwise the English UI silently shows Russian.
const root = join(__dirname, '../src');
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sources(path) : /\.tsx?$/.test(name) ? [path] : [];
  });
}

const cyrillic = /[А-Яа-яЁё]/;
const keys = new Map<string, string>();
for (const file of sources(root)) {
  const text = readFileSync(file, 'utf8');
  for (const match of text.matchAll(/\bt\(\s*(['"])((?:(?!\1)[^\\\n]|\\.)*)\1/g)) {
    const key = match[2]!;
    if (cyrillic.test(key)) keys.set(key, file.slice(root.length + 1));
  }
}

// The "About" table rows are passed to t() as data, not as literals.
const about = readFileSync(join(root, 'features/demo.tsx'), 'utf8');
for (const match of about.matchAll(/\b(?:feature|done|plan|imitation|build): '([^']+)'/g)) keys.set(match[1]!, 'features/demo.tsx');

// Server texts shown as is: plain-literal API errors and audit-log labels are translated on the client by exact match.
const api = join(__dirname, '../../api/src');
for (const name of readdirSync(api).filter(file => file.endsWith('.ts'))) {
  const text = readFileSync(join(api, name), 'utf8');
  for (const match of text.matchAll(/new ApiError\(\s*\d+\s*,\s*'[A-Z_]+'\s*,\s*'([^']+)'/g)) keys.set(match[1]!, `api/${name}`);
  for (const match of text.matchAll(/\b(?:conflict|badRequest|invalid)\(\s*'([^']+)'/g)) if (cyrillic.test(match[1]!)) keys.set(match[1]!, `api/${name}`);
  for (const match of text.matchAll(/\b(?:action|actorName): '([^']+)'/g)) keys.set(match[1]!, `api/${name}`);
  const labels = /const actionLabels[^}]+}/.exec(text)?.[0] ?? '';
  for (const match of labels.matchAll(/: '([^']+)'/g)) keys.set(match[1]!, `api/${name}`);
}

describe('#451 catalog coverage', () => {
  it('finds the t("...") calls it checks', () => {
    expect(keys.size).toBeGreaterThan(300);
  });

  for (const locale of ['en', 'kk'] as const) {
    it(`every Russian t("...") key has a ${locale} translation`, () => {
      const catalog = translations[locale] as Record<string, string>;
      const missing = [...keys].filter(([key]) => !catalog[key]?.trim()).map(([key, file]) => `${file}: ${key}`);
      expect(missing).toEqual([]);
    });
  }

  it('en and kk catalogs have the same keys', () => {
    expect(Object.keys(translations.kk).sort()).toEqual(Object.keys(translations.en).sort());
  });

  it('English translations contain no Cyrillic', () => {
    const leaked = Object.entries(translations.en).filter(([, value]) => cyrillic.test(value)).map(([key]) => key);
    expect(leaked).toEqual([]);
  });
});
