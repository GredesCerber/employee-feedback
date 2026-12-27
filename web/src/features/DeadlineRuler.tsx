import { localeNames, useI18n } from '../i18n';
import { useRevealOnView } from './designMotion';
import type { Complaint } from './complaint';
import './deadlineRuler.css';

const HOUR = 3_600_000, DAY = 24 * HOUR;
/** Пороги эскалации в часах просрочки: руководитель направления и администратор. Те же, что overdueSteps в api/src/escalation.ts. */
const ESCALATION_HOURS = [48, 120];

/** Второй уровень раньше 48 часов просрочки даёт только долгое отсутствие действий: по шкале этого не видно. */
export const escalatedByInactivity = (item: { escalationLevel?: number; overdueHours: number }) => item.escalationLevel === 2 && item.overdueHours < ESCALATION_HOURS[0]!;
const terminal: readonly Complaint['status'][] = ['implemented', 'rejected', 'closed'];
const percent = (value: number) => `${Math.min(100, Math.max(0, value * 100)).toFixed(2)}%`;

/** Шкала с делениями; читалке экрана ничего не сообщает: срок, остаток и просрочка рядом написаны текстом. */
function Ruler({ ticks, tall, from = 0, to, limit }: { ticks: number[]; tall: number[]; from?: number; to: number; limit?: number }) {
  const reveal = useRevealOnView<SVGSVGElement>();
  const passed = limit === undefined ? to : Math.min(to, limit);
  return <svg ref={reveal} className="deadline-ruler" aria-hidden="true" focusable="false" height="26" width="100%">
    <line className="ruler-base" x1="0" x2="100%" y1="19" y2="19" />
    {ticks.map(tick => <line key={tick} className="ruler-tick" x1={percent(tick)} x2={percent(tick)} y1="13" y2="19" />)}
    <rect className="ruler-passed" x={percent(from)} y="16" width={percent(passed - from)} height="6" />
    {limit !== undefined && to > limit && <rect className="ruler-over" x={percent(limit)} y="16" width={percent(to - limit)} height="6" />}
    {tall.map(tick => <line key={tick} className="ruler-limit" x1={percent(tick)} x2={percent(tick)} y1="2" y2="25" />)}
  </svg>;
}

/**
 * Путь обращения от подачи до срока; после срока шкала продолжается просрочкой. На итоговых статусах не показывается.
 * ends: 'left' — сколько осталось; 'dates' — даты, если остаток уже написан рядом; 'none' — только шкала.
 */
export function DeadlinePath({ item, now: clock = Date.now(), ends = 'left' }: { item: Pick<Complaint, 'createdAt' | 'dueAt' | 'status' | 'overdue'>; now?: number; ends?: 'left' | 'dates' | 'none' }) {
  const { t, locale } = useI18n();
  const start = Date.parse(item.createdAt), due = Date.parse(item.dueAt);
  if (terminal.includes(item.status) || !(due > start)) return null;
  // Просрочку решает сервер (item.overdue): часы браузера могут расходиться с его часами.
  const late = item.overdue, now = late ? Math.max(clock, due) : Math.min(Math.max(clock, start), due);
  const end = Math.max(due, now), at = (time: number) => (time - start) / (end - start);
  const days = Math.floor((end - start) / DAY);
  // Больше 60 делений сливаются в полосу.
  const ticks = days > 60 ? [] : Array.from({ length: days }, (_, index) => at(start + (index + 1) * DAY)).filter(tick => tick < 1);
  const left = Math.ceil((due - now) / DAY);
  const ruler = <Ruler ticks={ticks} tall={[at(due)]} to={at(now)} limit={at(due)} />;
  if (ends === 'none') return ruler;
  const short = new Intl.DateTimeFormat(localeNames[locale], { day: 'numeric', month: 'short' });
  return <div className="deadline-path">
    {ruler}
    <p className="deadline-path-ends"><span aria-hidden="true">{t('Подано')} {short.format(start)}</span>
      {ends === 'dates' ? <span aria-hidden="true" style={{ marginInlineEnd: percent(1 - at(due)) }}>{t('Срок')} {short.format(due)}</span>
        : <span className={late ? 'is-late' : undefined}>{late ? t('срок прошёл') : left <= 0 ? t('срок сегодня') : t('осталось дней: {count}', { count: left })}</span>}</p>
  </div>;
}

/** Просрочка на общей шкале: деление — сутки, высокие отметки — пороги эскалации. */
export function OverdueRuler({ hours }: { hours: number }) {
  const full = ESCALATION_HOURS[1]!;
  return <Ruler ticks={[24, 72, 96].map(hour => hour / full)} tall={[0, ...ESCALATION_HOURS].map(hour => hour / full)} to={hours / full} limit={0} />;
}

export function OverdueScale() {
  const { t } = useI18n();
  const full = ESCALATION_HOURS[1]!;
  return <div className="overdue-scale" aria-hidden="true"><span>{t('Срок')}</span>
    {ESCALATION_HOURS.map(hour => <span key={hour} style={{ insetInlineStart: percent(hour / full) }}>{hour} {t('ч')}</span>)}</div>;
}
