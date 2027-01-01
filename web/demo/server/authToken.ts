/**
 * Замена api/src/auth-token.ts только для демо: «сессия» — это выбранный вымышленный сотрудник.
 * Защищать нечего: данные лежат в браузере самого посетителя. Пароли не проверяются и не сохраняются.
 */
const PREFIX = 'demo.';
export const issueToken = (userId: string) => PREFIX + userId;
export const verifyToken = (token: string) => token.startsWith(PREFIX) ? token.slice(PREFIX.length) : null;
export const hashPassword = () => 'demo';
export const checkPassword = () => false;
