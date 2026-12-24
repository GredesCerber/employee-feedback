import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError, createApiClient, writeAuthSession } from '../api/client';
import type { ApiClient, AuthSession, components } from '../api/client';

export type Role = components['schemas']['Role'];

type Session = { role: Role; userId: string; userName: string; api: ApiClient; logout: () => void };
const isRole = (value: unknown): value is Role => value === 'employee' || value === 'manager' || value === 'admin';
const SessionContext = createContext<Session | null>(null);

/** Кто вошёл, известно из ответа на вход; актуальные роль и имя подтверждает сервер. */
export function SessionProvider({ children, session, onLogout }: { children: ReactNode; session: AuthSession; onLogout: () => void }) {
  const { token } = session;
  const [user, setUser] = useState(session.user);
  const api = useMemo(() => createApiClient({ token }), [token]);
  // Администратор мог сменить роль или деактивировать учётку, а срок сессии — истечь.
  useEffect(() => {
    let active = true;
    api.GET('/session').then(({ data }) => {
      if (!active || !data || !isRole(data.role)) return;
      const current = { id: data.id, name: data.name, role: data.role };
      setUser(current);
      writeAuthSession({ token, user: current });
    }).catch(error => { if (active && error instanceof ApiError && error.status === 401) onLogout(); });
    return () => { active = false; };
  }, [api, token, onLogout]);
  const value = useMemo<Session>(() => ({ role: user.role, userId: user.id, userName: user.name, api, logout: onLogout }), [user, api, onLogout]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error('SessionProvider is required');
  return session;
}
