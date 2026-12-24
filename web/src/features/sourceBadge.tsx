import { useI18n } from '../i18n';

/** Откуда взялся ответ помощника (ИИ, правила, шаблон): подпись видна всем, пояснение — в подсказке и для экранных дикторов. */
export function SourceBadge({ label, hint }: { label: string; hint: string }) {
  const { t } = useI18n();
  return <span className="source-badge" title={t(hint)}>{t(label)}<span className="visually-hidden">: {t(hint)}</span></span>;
}
