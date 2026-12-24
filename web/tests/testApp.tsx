import { act } from '@testing-library/react';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import App from '../src/App';
import type { AuthSession } from '../src/api/client';
import type { Role } from '../src/app/session';

/** Люди из тестовых данных: по одному на роль. */
export const people: Record<Role, AuthSession['user']> = {
  employee: { id: 'employee-1', name: 'Сотрудник закупок', role: 'employee' },
  manager: { id: 'manager-1', name: 'Руководитель закупок', role: 'manager' },
  admin: { id: 'admin-1', name: 'Администратор', role: 'admin' },
};
export const sessionOf = (user: AuthSession['user']): AuthSession => ({ token: `token-${user.id}`, user });
export const roleSession = (role: Role) => sessionOf(people[role]);
/** Кто сделал запрос: id из токена, который выдаёт sessionOf. */
export const requestUser = (request: Request) => /^Bearer token-(.+)$/.exec(request.headers.get('Authorization') ?? '')?.[1] ?? '';

let app: { opened: { current?: string }; navigate: (path: string) => void; setSession: (session: AuthSession | null) => void } | undefined;

/** Приложение с вошедшим пользователем; signInAs меняет его через выход, как на экране входа. */
export function TestApp({ role = 'employee', onLogout = () => undefined }: { role?: Role; onLogout?: () => void }) {
  const location = useLocation();
  const navigate = useNavigate();
  // Адрес, по которому открыли приложение: на экране входа он ждёт того, кто войдёт первым.
  const opened = useRef<string | undefined>(`${location.pathname}${location.search}`);
  const [session, setSession] = useState<AuthSession | null>(() => roleSession(role));
  useEffect(() => {
    app = { opened, navigate: path => { void navigate(path, { replace: true }); }, setSession };
    return () => { app = undefined; };
  }, [navigate]);
  return session && <App key={session.token} session={session} onLogout={onLogout} />;
}
/** Войти под другой ролью. Без path первый вход попадает на открытый адрес, следующие остаются на текущем. */
export async function signInAs(role: Role, path = app?.opened.current) {
  const current = app!;
  current.opened.current = undefined;
  await act(async () => { current.setSession(null); });
  if (path) await act(async () => { current.navigate(path); });
  await act(async () => { current.setSession(roleSession(role)); });
}
