import { useI18n } from '../i18n';

/** Эскалация зависших обращений (#413): уровень считает сервер, здесь он только называется. */
const labels: Record<number, string> = {
  1: 'Напоминание ответственному',
  2: 'Эскалация: руководитель направления',
  3: 'Эскалация: администратор',
};

/** Уровень выражен текстом, а не только цветом. */
export function EscalationBadge({ level }: { level: number | undefined }) {
  const { t } = useI18n();
  const label = level ? labels[level] : undefined;
  return label ? <span className={`escalation-badge escalation-${level}`}>{t(label)}</span> : null;
}

export function escalatedCount(items: { escalationLevel?: number }[]) {
  return items.filter(item => (item.escalationLevel ?? 0) >= 2).length;
}
