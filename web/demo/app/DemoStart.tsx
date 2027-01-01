import { useState } from 'react';
import type { AuthSession } from '../../src/api/client';
import type { Role } from '../../src/app/session';
import { useTheme } from '../../src/features/theme';
import { useI18n } from '../../src/i18n';
import LanguageSelect from '../../src/i18n/LanguageSelect';
import { useDemo } from './context';
import { SOURCE_URL, texts } from './texts';

const roles: Role[] = ['employee', 'manager', 'admin'];

/** Занимает в демо место экрана входа: вместо логина и пароля — одна из трёх ролей. */
export default function DemoStart({ onLogin }: { onLogin: (session: AuthSession) => void }) {
  useTheme();
  const { locale } = useI18n();
  const { account } = useDemo();
  const [missing, setMissing] = useState(false);
  const text = texts[locale];
  async function enter(role: Role) {
    const found = await account(role);
    if (found) onLogin(found); else setMissing(true);
  }
  return <main className="login-page demo-start" id="main">
    <section className="login-card" aria-labelledby="demo-title">
      <div className="login-top"><p className="login-brand">{text.project}</p><LanguageSelect className="login-language" /></div>
      <h1 id="demo-title">{text.title}</h1>
      <p className="login-lead">{text.lead}</p>
      <div className="demo-roles">
        {roles.map(role => <button key={role} type="button" onClick={() => void enter(role)}>
          <strong>{text.roles[role]}</strong><span>{text.open[role]}</span>
        </button>)}
      </div>
      {missing && <p className="field-error" role="alert">{text.missing}</p>}
      <h2>{text.stepsTitle}</h2>
      <ol>{text.steps.map(step => <li key={step}>{step}</li>)}</ol>
      <p className="login-note"><a href={SOURCE_URL}>{text.source}</a></p>
    </section>
  </main>;
}
