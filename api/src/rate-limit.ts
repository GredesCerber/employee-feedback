import type { FastifyInstance, FastifyRequest } from 'fastify';
import { verifyToken } from './auth-token.js';
import { ApiError } from './http.js';

function integerSetting(name: string, fallback: number, minimum: number): number {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  const parsed = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(parsed) || parsed < minimum) {
    throw new Error(`${name} must be an integer >= ${minimum}`);
  }
  return parsed;
}

/** GET routes that may call the AI provider, so they cost like a write. */
const AI_ROUTES = new Set(['/complaints/suggest-category', '/summary/digest']);
/** Expired windows are dropped once a map grows past this: client addresses are not a finite catalogue. */
const PRUNE_ABOVE = 1000;

/** Per-process fixed windows, keyed by user; AI reads without a user and sign-in attempts are keyed by client address. */
export function registerRateLimit(app: FastifyInstance) {
  const configuredLimit = integerSetting('RATE_LIMIT_MAX', 30, 0);
  const windowSeconds = integerSetting('RATE_LIMIT_WINDOW_S', 60, 1);
  if (!Number.isSafeInteger(windowSeconds * 1000)) throw new Error('RATE_LIMIT_WINDOW_S is too large');
  const limit = process.env.NODE_ENV === 'test' ? 0 : configuredLimit;
  const windows = new Map<string, { count: number; expiresAt: number }>();
  app.addHook('onRequest', async (request, reply) => {
    const write = request.method === 'POST' || request.method === 'PATCH';
    // HEAD runs the same handler as GET.
    const aiRead = (request.method === 'GET' || request.method === 'HEAD') && AI_ROUTES.has(request.routeOptions.url ?? '');
    if (!write && !aiRead) return;
    reply.header('X-RateLimit-Limit', limit);
    if (limit === 0) {
      reply.header('X-RateLimit-Remaining', 0);
      return;
    }
    const who = writeKey(app, request);
    // Behind a proxy every client shares one address, so a known user gets a window of their own.
    // Sign-in has its own window per address, so rejected writes of others cannot lock everybody out.
    const key = aiRead ? `ai:${who === 'unauthenticated' ? request.ip : who}`
      : request.routeOptions.url === '/auth/login' ? `login:${request.ip}` : who;
    const now = Date.now();
    if (windows.size > PRUNE_ABOVE) for (const [name, entry] of windows) if (now >= entry.expiresAt) windows.delete(name);
    let window = windows.get(key);
    if (!window || now >= window.expiresAt) {
      window = { count: 0, expiresAt: now + windowSeconds * 1000 };
      windows.set(key, window);
    }
    if (window.count >= limit) {
      reply.header('X-RateLimit-Remaining', 0);
      reply.header('Retry-After', Math.max(1, Math.ceil((window.expiresAt - now) / 1000)));
      throw new ApiError(429, 'RATE_LIMITED', write ? 'Слишком много запросов записи. Повторите после указанного интервала.'
        : 'Слишком много запросов к ИИ. Повторите после указанного интервала.');
    }
    window.count++;
    reply.header('X-RateLimit-Remaining', limit - window.count);
  });
}

/** The user of a signed session. Everything else shares one bucket: untrusted input cannot grow the map. */
function writeKey(app: FastifyInstance, request: FastifyRequest): string {
  const bearer = /^Bearer (\S+)$/.exec(String(request.headers.authorization ?? ''))?.[1];
  const id = bearer ? verifyToken(bearer) : null;
  return id !== null && app.store.users.some(user => user.id === id) ? id : 'unauthenticated';
}
