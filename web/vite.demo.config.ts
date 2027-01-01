import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * Демо для GitHub Pages: тот же фронтенд и те же обработчики API, что в обычной программе, но всё работает в браузере.
 * Обычная сборка (vite.config.ts) об этих файлах не знает: подмены ниже существуют только здесь.
 */
const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const outDir = at('./dist-demo');

/** Вместо модулей слева в демо попадают модули справа. */
const replacements: Record<string, string> = {
  // Вход по паролю заменён выбором роли: паролей в демо нет совсем.
  [at('./src/app/LoginPage.tsx')]: at('./demo/app/DemoStart.tsx'),
  [at('./src/app/brand.ts')]: at('./demo/app/brand.ts'),
  [at('./src/features/mapLayer.ts')]: at('./demo/app/mapLayer.ts'),
  [at('../api/src/auth-token.ts')]: at('./demo/server/authToken.ts'),
  // Клиенты ИИ в сборку не входят.
  [at('../api/src/ai/translate.ts')]: at('./demo/server/noTranslator.ts'),
};
const nodeModules = new Set(['node:fs', 'node:crypto', 'node:path']);
const fromServer = (id: string) => id.startsWith(at('../api/src/')) || id.startsWith(at('../tests/fixtures/'));

function demoModules(): Plugin {
  return {
    name: 'demo-modules',
    enforce: 'pre',
    async resolveId(source, importer) {
      if (nodeModules.has(source) && importer && fromServer(importer)) return at('./demo/server/nodeShims.ts');
      if (!source.startsWith('.') || !importer) return null;
      const found = await this.resolve(source, importer, { skipSelf: true });
      return found ? replacements[found.id] ?? null : null;
    },
    /** Контракт, справочник и вымышленные обращения сервер читает с диска; в демо они становятся частью сборки. */
    transform(code, id) {
      if (!fromServer(id)) return null;
      const literal = (path: string) => JSON.stringify(JSON.stringify(JSON.parse(readFileSync(resolve(dirname(id), path), 'utf8'))));
      const next = code
        .replace(/readFileSync\(new URL\('([^']+)', import\.meta\.url\), 'utf8'\)/g, (_match, path: string) => literal(path))
        .replace(/readJson\('([^']+)'\)/g, (_match, path: string) => `JSON.parse(${literal(path)})`);
      return next === code ? null : { code: next, map: null };
    },
  };
}

/** Тема до первой отрисовки; ключ — с приставкой демо, см. demo/app/storage.ts. */
const themeScript = "try{var t=localStorage.getItem('employee-feedback-demo:theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}";

/** Страница сама запрещает браузеру любые запросы наружу, а 404.html возвращает её при перезагрузке внутренних адресов. */
function demoPage(): Plugin {
  const hash = createHash('sha256').update(themeScript).digest('base64');
  // unsafe-eval нужен ajv: он собирает проверки полей из контракта во время работы.
  const policy = `default-src 'self'; connect-src 'self'; img-src 'self' data:; script-src 'self' 'unsafe-eval' 'sha256-${hash}'; form-action 'none'; base-uri 'none'`;
  return {
    name: 'demo-page',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' },
      { tag: 'script', children: themeScript, injectTo: 'head' },
    ],
    closeBundle() {
      copyFileSync(resolve(outDir, 'index.html'), resolve(outDir, '404.html'));
      writeFileSync(resolve(outDir, '.nojekyll'), '');
    },
  };
}

export default defineConfig({
  root: at('./demo'),
  base: '/employee-feedback/',
  publicDir: at('./public'),
  plugins: [demoModules(), demoPage(), react()],
  // Настройки сервера из окружения в браузере не существуют: действуют значения по умолчанию.
  define: process.env.VITEST ? {} : { 'process.env': '{}' },
  build: { outDir, emptyOutDir: true, chunkSizeWarningLimit: 1200 },
  server: { fs: { allow: [at('..')] } },
  test: { environment: 'jsdom', include: ['tests/**/*.test.{ts,tsx}'], setupFiles: [at('./tests/setup.ts')], restoreMocks: true },
});
