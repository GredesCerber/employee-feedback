// Проверка собранного демо (GitHub Pages) в браузере. Сначала соберите его: npm --prefix web run demo:build
// Запуск: npm --prefix tests/e2e run demo
import { defineConfig, devices } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const port = process.env.DEMO_PORT ?? '4173';

export default defineConfig({
  testDir: '.',
  testMatch: '*.demo.mjs',
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  timeout: 60_000,
  reporter: [['list']],
  outputDir: '../test-results',
  use: { ...devices['Desktop Chrome'], baseURL: `http://127.0.0.1:${port}/employee-feedback/`, locale: 'ru-RU', actionTimeout: 15_000,
    screenshot: 'only-on-failure' },
  webServer: {
    command: 'node tests/e2e/demo/serve.mjs', cwd: fileURLToPath(new URL('../../../', import.meta.url)),
    url: `http://127.0.0.1:${port}/employee-feedback/`, env: { DEMO_PORT: port }, reuseExistingServer: !process.env.CI,
  },
});
