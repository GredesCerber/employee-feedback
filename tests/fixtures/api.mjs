// API для тестов: приложение с синтетическими данными и вход по подписанному токену, как у настоящего пользователя.
import * as api from '../../api/dist/app.js';
import { issueToken } from '../../api/dist/auth-token.js';
import { dataset } from './dataset.mjs';

export { dataset };
export const buildApp = (options = {}, extra = {}) => api.buildApp(options, { initialData: dataset(), ...extra });
export const buildHostedApp = (options = {}, extra = {}) => api.buildHostedApp(options, { initialData: dataset(), ...extra });
/** Заголовок Authorization пользователя: токен подписывает тот же код, что и POST /auth/login. */
export const bearer = userId => `Bearer ${issueToken(userId)}`;
