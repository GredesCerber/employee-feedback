import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import { texts } from '../app/texts';

const web = resolve(import.meta.dirname, '../..');
const read = (path: string) => readFileSync(resolve(web, path), 'utf8');

test('обычная программа не знает о демо: вход без пароля в неё не попадёт', () => {
  const files = (readdirSync(resolve(web, 'src'), { recursive: true }) as string[]).filter(name => /\.tsx?$/.test(name));
  expect(files.length).toBeGreaterThan(40);
  for (const name of files) expect(read(`src/${name}`), name).not.toMatch(/from ['"][^'"]*demo\/|import\(['"][^'"]*demo\//);
  expect(read('vite.config.ts')).not.toMatch(/demo/);
  expect(read('index.html')).not.toMatch(/demo/);
});

test('тексты демо есть на трёх языках и в одинаковом объёме', () => {
  const shape = (value: unknown): unknown => Array.isArray(value) ? value.length : typeof value === 'object' && value ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, shape(item)])) : Boolean(value);
  expect(shape(texts.en)).toEqual(shape(texts.ru));
  expect(shape(texts.kk)).toEqual(shape(texts.ru));
  expect(JSON.stringify(texts.en)).not.toMatch(/[а-яё]/i);
});
