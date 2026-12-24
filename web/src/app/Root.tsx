import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import App from '../App';
import { I18nProvider } from '../i18n';
import LoginPage from './LoginPage';
import { createApiClient, readAuthSession, writeAuthSession } from '../api/client';
import type { AuthSession } from '../api/client';

/** Без сессии показываем вход; сессия запоминается в браузере до выхода или истечения срока. */
export default function Root() {
  const [session, setSession] = useState<AuthSession | null>(readAuthSession);
  const navigate = useNavigate();
  const login = useCallback((next: AuthSession) => { writeAuthSession(next); setSession(next); }, []);
  const logout = useCallback(() => {
    // Выход попадает в журнал действий; результат запроса не важен для выхода из интерфейса.
    if (session) void createApiClient({ token: session.token }).POST('/auth/logout').catch(() => undefined);
    writeAuthSession(null); setSession(null);
    // Следующий вошедший начинает со своей домашней страницы, а не с чужого адреса.
    navigate('/', { replace: true });
  }, [session, navigate]);
  if (!session) return <I18nProvider><LoginPage onLogin={login} /></I18nProvider>;
  return <App key={session.token} session={session} onLogout={logout} />;
}
