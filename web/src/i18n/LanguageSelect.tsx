import { useI18n } from './index';
import type { Locale } from './locale';

/** Language names are shown in their own language, so they are never translated. */
const options: { locale: Locale; short: string; name: string }[] = [
  { locale: 'en', short: 'EN', name: 'English' },
  { locale: 'ru', short: 'RU', name: 'Русский' },
  { locale: 'kk', short: 'KK', name: 'Қазақша' },
];

/** Shared language switcher (header and sign-in screen): EN | RU | KK; the provider saves the choice. */
export default function LanguageSelect({ className = '' }: { className?: string }) {
  const { locale, setLocale } = useI18n();
  return <div role="group" aria-label="Language / Язык / Тіл" className={`language-switch ${className}`.trim()}>
    {options.map(option => <button key={option.locale} type="button" lang={option.locale} aria-label={`${option.short} · ${option.name}`} title={option.name}
      aria-pressed={locale === option.locale} onClick={() => setLocale(option.locale)}>{option.short}</button>)}
  </div>;
}
