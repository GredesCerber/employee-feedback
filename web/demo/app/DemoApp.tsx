import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { BrowserRouter } from 'react-router-dom';
import Root from '../../src/app/Root';
import type { Role } from '../../src/app/session';
import { readAuthSession, writeAuthSession } from '../../src/api/client';
import { THEME_STORAGE_KEY } from '../../src/features/theme';
import { LOCALE_STORAGE_KEY, readStoredLocale } from '../../src/i18n/locale';
import type { DemoServer } from '../server/server';
import { DemoContext } from './context';
import type { DemoStorage } from './storage';
import { SOURCE_URL, texts } from './texts';
import './demo.css';

const roles: Role[] = ['employee', 'manager', 'admin'];
type Props = { server: DemoServer; local: DemoStorage; session: DemoStorage; basename?: string };

/** Настоящее приложение и полоса демо над ним. Смена роли или данных открывает приложение заново. */
export default function DemoApp({ server, local, session, basename = import.meta.env.BASE_URL.replace(/\/$/, '') }: Props) {
  const subscribe = useCallback((listener: () => void) => local.subscribe(listener), [local]);
  const locale = useSyncExternalStore(subscribe, readStoredLocale);
  const role = useSyncExternalStore(subscribe, () => readAuthSession()?.user.role ?? null);
  const [run, setRun] = useState(0);
  const [status, setStatus] = useState('');
  const text = texts[locale];
  const context = useMemo(() => ({ account: server.account }), [server]);

  /** Имя в сессии берётся из текущих данных: после сброса и смены языка оно другое. */
  const signIn = useCallback(async (next: Role) => {
    const account = await server.account(next);
    if (account) writeAuthSession(account);
    return account;
  }, [server]);
  async function choose(next: Role) {
    setStatus('');
    const account = await signIn(next);
    if (!account) { setStatus(text.missing); return; }
    // Открытое обращение остаётся на экране и у другой роли, если ей его видно: так виден весь путь обращения.
    const card = /\/(?:my|queue)\/([^/]+)\/?$/.exec(window.location.pathname)?.[1];
    const keep = card !== undefined && next !== 'admin' && await server.canOpen(card, account);
    window.history.replaceState(null, '', keep ? `${basename}/${next === 'employee' ? 'my' : 'queue'}/${card}` : `${basename}/`);
    setRun(value => value + 1);
  }
  async function reset() {
    await server.reset();
    local.clearExcept(['data', 'auth-session', THEME_STORAGE_KEY, LOCALE_STORAGE_KEY]);
    session.clear();
    if (role) await signIn(role);
    window.history.replaceState(null, '', `${basename}/`);
    setRun(value => value + 1);
    setStatus(text.resetDone);
  }

  const shownLocale = useRef(locale);
  // Из-за выбора языка приложение открывается заново: фокус возвращаем на переключатель языка.
  const focusLanguage = useRef(false);
  useEffect(() => {
    if (shownLocale.current === locale) return;
    shownLocale.current = locale;
    setStatus('');
    // Начатый текст дороже языка примеров: приложение открывается заново только с пустыми полями.
    if ([...document.querySelectorAll<HTMLTextAreaElement>('main textarea')].some(field => field.value.trim())) return;
    void server.followLanguage().then(async changed => {
      if (!changed) return;
      const current = readAuthSession()?.user.role;
      if (current) await signIn(current);
      focusLanguage.current = true;
      setRun(value => value + 1);
    });
  }, [locale, server, signIn]);
  useEffect(() => {
    if (focusLanguage.current) document.querySelector<HTMLElement>('.language-switch [aria-pressed="true"]')?.focus();
    focusLanguage.current = false;
  }, [run]);

  return <>
    <aside className="demo-bar" aria-label={text.label}>
      <p className="demo-bar-notice"><strong>{text.badge}.</strong> {text.notice}</p>
      <div className="demo-bar-actions">
        <div className="demo-bar-roles" role="group" aria-label={text.roleGroup}>
          {roles.map(item => <button key={item} type="button" aria-pressed={role === item} onClick={() => void choose(item)}>{text.roles[item]}</button>)}
        </div>
        <button type="button" className="demo-bar-reset" onClick={() => void reset()}>{text.reset}</button>
      </div>
      <details className="demo-bar-about">
        <summary>{text.about}</summary>
        <ul>{text.facts.map(fact => <li key={fact}>{fact}</li>)}</ul>
        <p><a href={SOURCE_URL}>{text.source}</a></p>
      </details>
      <p className="demo-bar-status" role="status">{status}</p>
    </aside>
    <DemoContext.Provider value={context}>
      <BrowserRouter key={run} basename={basename}><Root /></BrowserRouter>
    </DemoContext.Provider>
  </>;
}
