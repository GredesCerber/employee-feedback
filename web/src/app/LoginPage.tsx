import { useState } from 'react';
import type { FormEvent } from 'react';
import { useI18n, localizeError } from '../i18n';
import { createApiClient } from '../api/client';
import type { AuthSession } from '../api/client';
import LanguageSelect from '../i18n/LanguageSelect';
import { useBrandName } from './brand';
import { useTheme } from '../features/theme';

/** Экран входа по логину и паролю. Учётные записи создаёт администратор. */
export default function LoginPage({ onLogin }: { onLogin: (session: AuthSession) => void }) {
  useTheme();
  const { t, locale } = useI18n();
  const brand = useBrandName();
  const [credentials, setCredentials] = useState({ login: '', password: '' });
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  async function signIn(event: FormEvent) {
    event.preventDefault();
    setFailure(''); setBusy(true);
    try {
      const { data } = await createApiClient().POST('/auth/login', { body: { login: credentials.login.trim(), password: credentials.password } });
      if (data) onLogin({ token: data.token, user: { id: data.user.id, name: data.user.name, role: data.user.role } });
    } catch (error) {
      setFailure(error instanceof Error ? localizeError(locale, error.message) : t('Не удалось войти.'));
    } finally { setBusy(false); }
  }
  return <main className="login-page" id="main">
    <section className="login-card" aria-labelledby="login-title">
      <div className="login-top">
        <p className="login-brand">{brand}</p>
        <LanguageSelect className="login-language" />
      </div>
      <h1 id="login-title">{t('Вход в систему')}</h1>
      <p className="login-lead">{t('Войдите по логину и паролю.')}</p>
      <form className="login-password" onSubmit={signIn} aria-label={t('Вход по логину и паролю')}>
        <label>{t('Логин (код или ФИО)')}<input autoComplete="username" value={credentials.login} required maxLength={200}
          onChange={event => setCredentials({ ...credentials, login: event.target.value })} /></label>
        <label>{t('Пароль')}<input type="password" autoComplete="current-password" value={credentials.password} required maxLength={100}
          onChange={event => setCredentials({ ...credentials, password: event.target.value })} /></label>
        {failure && <p className="field-error" role="alert">{failure}</p>}
        <button type="submit" disabled={busy || !credentials.login.trim() || !credentials.password}>{t('Войти')}</button>
      </form>
      <p className="login-note">{t('Учётную запись и пароль выдаёт администратор.')}</p>
    </section>
  </main>;
}
