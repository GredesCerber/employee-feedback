import { registerAdmin } from '../../../api/src/admin.js';
import { registerAdvice } from '../../../api/src/advice.js';
import { registerAuth } from '../../../api/src/auth.js';
import { registerComplaints } from '../../../api/src/complaints.js';
import { registerDigest } from '../../../api/src/digest.js';
import { registerDiscovery } from '../../../api/src/discovery.js';
import { registerEngagement } from '../../../api/src/engagement.js';
import { configureErrors } from '../../../api/src/http.js';
import { registerLifecycle } from '../../../api/src/lifecycle.js';
import { registerNotifications } from '../../../api/src/notifications.js';
import { registerTranslations } from '../../../api/src/translations.js';
import { registerUndo } from '../../../api/src/undo.js';
import type { ComplaintStore } from '../../../api/src/store.js';
import { demoAi, demoTranslator } from './ai.js';
import { randomUUID } from './nodeShims.js';

interface DemoRequest {
  method: string; url: string; id: string; headers: Record<string, string>; body: unknown;
  params: Record<string, string>; routeOptions: { url?: string }; log: typeof log;
}
interface DemoReply {
  statusCode: number; headers: Headers; payload: unknown;
  code(status: number): DemoReply; header(name: string, value: unknown): DemoReply; send(payload?: unknown): DemoReply;
}
type Handler = (request: DemoRequest, reply: DemoReply) => unknown;
type ErrorHandler = (error: unknown, request: DemoRequest, reply: DemoReply) => unknown;
interface Route { method: string; url: string; pattern: RegExp; names: string[]; handler: Handler }

const log = { info() {}, warn() {}, error(error: unknown) { console.error(error); } };
const BODY_LIMIT = 64 * 1024;
const failure = (statusCode: number) => Object.assign(new Error('Bad request'), { statusCode });

function createReply(): DemoReply {
  const reply: DemoReply = {
    statusCode: 200, headers: new Headers(), payload: undefined,
    code(status) { reply.statusCode = status; return reply; },
    header(name, value) { reply.headers.set(name, String(value)); return reply; },
    send(payload) { reply.payload = payload; return reply; },
  };
  return reply;
}

/**
 * Обработчики из api/src без сервера: эта функция исполняет только то, чем они пользуются из Fastify.
 * Права ролей, проверки полей и переходы статусов поэтому те же, что в настоящей программе, а не их копия.
 */
export function createDemoApp(store: ComplaintStore): (request: Request) => Promise<Response> {
  const routes: Route[] = [];
  const hooks: Record<string, Handler[]> = { onRequest: [], onResponse: [] };
  let onError: ErrorHandler = error => { throw error; };
  const route = (method: string) => (url: string, handler: Handler) => {
    const names: string[] = [];
    const pattern = new RegExp(`^${url.replace(/:(\w+)/g, (_match, name: string) => { names.push(name); return '([^/]+)'; })}$`);
    routes.push({ method, url, pattern, names, handler });
  };
  const app = {
    store, ai: demoAi, log,
    get: route('GET'), post: route('POST'), patch: route('PATCH'),
    addHook(name: string, hook: Handler) { (hooks[name] ??= []).push(hook); },
    setErrorHandler(handler: ErrorHandler) { onError = handler; },
  };
  const fastify = app as unknown as Parameters<typeof registerAdmin>[0];
  configureErrors(fastify);
  registerComplaints(fastify);
  registerDiscovery(fastify);
  registerLifecycle(fastify);
  registerAdmin(fastify);
  registerAuth(fastify);
  registerUndo(fastify);
  registerNotifications(fastify);
  registerDigest(fastify);
  registerEngagement(fastify);
  registerTranslations(fastify, demoTranslator);
  registerAdvice(fastify);

  function find(method: string, path: string) {
    const fitting = routes.filter(entry => entry.method === method && entry.pattern.test(path));
    // /complaints/export — адрес выгрузки, а не обращение с таким номером.
    return fitting.find(entry => entry.names.length === 0) ?? fitting[0];
  }

  return async incoming => {
    const address = new URL(incoming.url);
    const path = address.pathname.replace(/^\/api(?=\/|$)/, '') || '/';
    const found = find(incoming.method, path);
    const request: DemoRequest = {
      method: incoming.method, url: path + address.search, id: randomUUID(), body: undefined, log,
      headers: Object.fromEntries(incoming.headers), routeOptions: found ? { url: found.url } : {},
      params: Object.fromEntries((found?.pattern.exec(path)?.slice(1) ?? []).map((value, index) => [found!.names[index], decodeURIComponent(value)])),
    };
    const reply = createReply();
    try {
      if (!found) { reply.code(404).send({ code: 'NOT_FOUND', message: 'Не найдено.', requestId: request.id }); }
      else {
        for (const hook of hooks.onRequest) await hook(request, reply);
        const text = incoming.method === 'GET' ? '' : await incoming.text();
        if (new TextEncoder().encode(text).length > BODY_LIMIT) throw failure(413);
        if (text) { try { request.body = JSON.parse(text); } catch { throw failure(400); } }
        const result = await found.handler(request, reply);
        if (result !== reply) reply.send(result);
      }
    } catch (error) { await onError(error, request, reply); }
    for (const hook of hooks.onResponse) await hook(request, reply);
    reply.headers.set('X-Request-Id', request.id);
    if (typeof reply.payload === 'string') return new Response(reply.payload, { status: reply.statusCode, headers: reply.headers });
    reply.headers.set('content-type', 'application/json; charset=utf-8');
    return new Response(JSON.stringify(reply.payload), { status: reply.statusCode, headers: reply.headers });
  };
}
