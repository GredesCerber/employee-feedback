import { verifyToken } from './auth-token.js';
import { readFileSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { fullFormats } from 'ajv-formats/dist/formats.js';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Complaint, ComplaintView, HistoryEvent, Role, User } from './model.js';
import { terminalStatuses } from './model.js';
import { escalationEvents, escalationOf } from './escalation.js';

export const contract = JSON.parse(readFileSync(new URL('../../contracts/api.yaml', import.meta.url), 'utf8'));
const ajv = new Ajv2020({ strict: false, allErrors: true, formats: fullFormats });
ajv.addSchema(contract, 'contract');
const validators = new Map<string, ReturnType<typeof ajv.compile>>();
const listParameters = contract.paths['/complaints'].get.parameters as { name: string; schema: Record<string, unknown> }[];
// `simulated` is an additive filter documented in the operation description, outside the fixed parameter list.
const extraListFilters = ['simulated'];
const listQueryValidator = ajv.compile({ type: 'object', additionalProperties: false,
  properties: Object.fromEntries([...listParameters.map(parameter => [parameter.name,
    parameter.schema.$ref ? { $ref: `contract${parameter.schema.$ref}` } : parameter.schema]),
    ...extraListFilters.map(name => [name, { type: 'boolean' }])]) });

export interface ListQuery {
  departmentId?: string; categoryId?: string; status?: string; type?: string;
  dueAfter?: string; dueBefore?: string; overdue?: boolean; queue?: string; q?: string;
  limit?: number; offset?: number; simulated?: boolean; status_group?: 'open'; assignee?: 'me';
}
export function listQuery(request: FastifyRequest, paginated = true): ListQuery {
  const params = queryParameters(request, [...listParameters.map(parameter => parameter.name), ...extraListFilters]
    .filter(name => paginated || (name !== 'limit' && name !== 'offset')));
  const value: Record<string, unknown> = {};
  for (const [key, input] of params) {
    if (key === 'limit' || key === 'offset') {
      if (!/^\d+$/.test(input) || !Number.isSafeInteger(Number(input))) invalid('Некорректная пагинация.');
      value[key] = Number(input);
    } else if (key === 'simulated') {
      if (!['true', 'false'].includes(input)) invalid('Фильтр simulated задаётся true или false.');
      value[key] = input === 'true';
    } else if (key === 'overdue') {
      if (!['true', 'false'].includes(input)) invalid('Просрочка задаётся true или false.');
      value[key] = input === 'true';
    } else value[key] = input;
  }
  if (!listQueryValidator(value)) invalid('Некорректный фильтр.');
  const result = value as ListQuery;
  if (result.q !== undefined && result.q.trim() === '') invalid('Поисковый запрос не может быть пустым.');
  if (result.dueAfter && result.dueBefore && Date.parse(result.dueAfter) > Date.parse(result.dueBefore)) {
    invalid('Начало диапазона срока позже окончания.');
  }
  return result;
}

export class ApiError extends Error {
  constructor(public statusCode: number, public code: string, message: string,
    public details?: { field: string; message: string }[]) { super(message); }
}
export function invalid(message = 'Некорректные поля запроса.'): never {
  throw new ApiError(422, 'VALIDATION_ERROR', message);
}
export function validateBody<T>(name: string, value: unknown): T {
  let validate = validators.get(name);
  if (!validate) {
    validate = ajv.compile({ $ref: `contract#/components/schemas/${name}` });
    validators.set(name, validate);
  }
  if (!validate(value)) {
    const details = validate.errors?.filter(error => error.keyword === 'maxLength').map(error => ({
      field: error.instancePath.slice(1).split('/').map(part => part.replace(/~1/g, '/').replace(/~0/g, '~')).join('.'),
      message: `Допустимо не более ${error.params.limit} символов.`,
    }));
    throw new ApiError(422, 'VALIDATION_ERROR', 'Некорректные поля запроса.', details?.length ? details : undefined);
  }
  return value as T;
}
export function identity(app: FastifyInstance, request: FastifyRequest, roles?: Role[]): User {
  const bearer = /^Bearer (\S+)$/.exec(String(request.headers.authorization ?? ''))?.[1];
  // Without demo mode only a signed token names the user; the demo header is ignored.
  const id = bearer ? verifyToken(bearer) : app.demoMode ? request.headers['x-demo-user'] : undefined;
  const user = typeof id === 'string' ? app.store.users.find(user => user.id === id) : undefined;
  if (!user) throw new ApiError(401, 'UNAUTHENTICATED', bearer ? 'Сессия недействительна, войдите снова.'
    : app.demoMode ? 'Выберите известного демо-пользователя.' : 'Войдите по логину и паролю.');
  if (roles && !roles.includes(user.role)) throw new ApiError(403, 'FORBIDDEN', 'Роль не разрешает это действие.');
  return user;
}
export function visibleComplaint(app: FastifyInstance, id: string, user: User): Complaint {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) invalid('Некорректный идентификатор обращения.');
  const item = app.store.get(id);
  if (!item || (user.role === 'employee' && item.author.id !== user.id)) {
    throw new ApiError(404, 'NOT_FOUND', 'Обращение не найдено.');
  }
  return item;
}
/** Simulator marker is retained independently of response redaction. */
export function isSimulated(request: FastifyRequest): boolean {
  return request.server.demoMode && process.env.DEMO_SIMULATION_ENABLED === 'true' && request.headers['x-demo-source'] === 'simulator';
}
/** Redact only response views; the stored author remains available for access checks. */
export function present(item: Complaint, now = Date.now(), viewer?: User): ComplaintView {
  const history = withEscalations(item, item.history.map(event => ({ ...event, simulated: event.simulated ?? false })), now);
  const { level, reason } = escalationOf(item, now);
  const view = { ...item, simulated: item.simulated ?? false, history,
    // Sent only when escalated, so an untouched request reads exactly as it is stored.
    ...(level > 0 ? { escalationLevel: level, escalationReason: reason! } : {}),
    overdue: !terminalStatuses.includes(item.status) && Date.parse(item.dueAt) < now };
  if (!item.anonymous || viewer?.id === item.author.id) return view;
  return { ...view, author: { name: 'Аноним' },
    comments: item.comments.map(comment => ({ ...comment,
      author: comment.author.id === item.author.id ? { name: 'Автор (аноним)' as const } : comment.author })),
    history: history.map(event => ({ ...event,
      actor: event.actor?.id === item.author.id ? { name: 'Автор (аноним)' as const } : event.actor })),
  };
}
/** Adds derived escalation events (level 2 and up) by time; stored events keep their order. */
function withEscalations(item: Complaint, history: HistoryEvent[], now: number): HistoryEvent[] {
  const merged = [...history];
  for (const event of escalationEvents(item, now).filter(entry => entry.level >= 2)) {
    const at = Date.parse(event.at);
    const later = merged.findIndex(entry => Date.parse(entry.createdAt) > at);
    merged.splice(later === -1 ? merged.length : later, 0, {
      id: `${item.id}-escalation-${event.level}-${at}`, kind: 'escalated', actor: null, createdAt: event.at,
      fromStatus: null, toStatus: null, text: event.reason, simulated: false });
  }
  return merged;
}
export function queryParameters(request: FastifyRequest, allowed: string[]): URLSearchParams {
  const params = new URL(request.url, 'http://localhost').searchParams;
  for (const key of params.keys()) {
    if (!allowed.includes(key) || params.getAll(key).length !== 1) invalid('Неизвестный или повторяющийся параметр.');
  }
  return params;
}
export function configureErrors(app: FastifyInstance) {
  app.addHook('onRequest', async (request) => {
    const contentType = request.headers['content-type'];
    if (['POST', 'PATCH'].includes(request.method) && contentType
      && contentType.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
      throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Требуется application/json.');
    }
  });
  app.setErrorHandler((error, request, reply) => {
    const requestId = request.id;
    if (error instanceof ApiError) return reply.code(error.statusCode).send({ code: error.code, message: error.message,
      ...(error.details ? { details: error.details } : {}), requestId });
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 400) return reply.code(400).send({ code: 'BAD_REQUEST', message: 'Некорректный JSON или запрос.', requestId });
    if (status === 413) return reply.code(413).send({ code: 'PAYLOAD_TOO_LARGE', message: 'Запрос слишком большой.', requestId });
    if (status === 415) return reply.code(415).send({ code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Требуется application/json.', requestId });
    request.log.error(error);
    return reply.code(500).send({ code: 'INTERNAL_ERROR', message: 'Внутренняя ошибка сервера.', requestId });
  });
}
