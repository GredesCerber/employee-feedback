// Раздаёт собранное демо так же, как GitHub Pages: только файлы, путь /employee-feedback/, неизвестный адрес — 404.html с кодом 404.
// Запуск: npm --prefix web run demo:build && node tests/e2e/demo/serve.mjs  (порт: DEMO_PORT, по умолчанию 4173)
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../web/dist-demo/', import.meta.url));
const base = '/employee-feedback/';
const port = Number(process.env.DEMO_PORT ?? 4173);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.ttf': 'font/ttf' };

createServer(async (request, response) => {
  const { pathname } = new URL(request.url, 'http://localhost');
  if (pathname === base.slice(0, -1)) return response.writeHead(301, { location: base }).end();
  const name = pathname === base ? 'index.html' : pathname.startsWith(base) ? normalize(decodeURIComponent(pathname.slice(base.length))) : '';
  const send = (status, body, type) => response.writeHead(status, { 'content-type': type ?? 'application/octet-stream' }).end(body);
  try {
    if (!name || name.startsWith('..')) throw new Error('outside');
    send(200, await readFile(join(root, name)), types[extname(name)]);
  } catch {
    // Чужой путь вне /employee-feedback/ демо не обслуживает.
    if (pathname.startsWith(base)) send(404, await readFile(join(root, '404.html')), types['.html']); else send(404, 'Not found', 'text/plain');
  }
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}${base}`));
