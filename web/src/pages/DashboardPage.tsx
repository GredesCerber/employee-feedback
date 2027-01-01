import { useI18n, localeNames, referenceLabel, type Locale } from '../i18n';
import { useCallback, useId, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useSession } from '../app/session';
import type { components } from '../api/client';
import { requireData, useResource } from '../features/data';
import { dateLabel, Loading, LoadError } from '../features/complaint';
import { BarChart, useContainerWidth } from './SummaryPage';
import { CompletionSignal } from '../features/CompletionSignal';
import { CountUp } from '../features/CountUp';
import { useRevealOnView } from '../features/designMotion';
import { escalatedByInactivity, OverdueRuler, OverdueScale } from '../features/DeadlineRuler';
import { EscalationBadge, escalatedCount } from '../features/escalation';
import { ImpactPanel } from '../features/ImpactPanel';
import { ProblemsPanel } from '../features/sharedProblems';
import { WeeklyDigest } from '../features/weeklyDigest';
import { ChartHeader, CollapsiblePanel, ShowAllButton, useShowAll } from '../features/collapsiblePanel';
import './dashboard.css';

type DayCount = components['schemas']['DayCount'];

/** «2026-11-10» → «10.11» (ru) or «11/10» (en) in UTC: the dates in the response are already UTC days. */
const shortDate = (iso: string, locale: Locale) => new Intl.DateTimeFormat(localeNames[locale], { day: '2-digit', month: '2-digit', timeZone: 'UTC' }).format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));

const LINE = { height: 188, left: 44, right: 20, top: 14, bottom: 45 };

/** Линейный график «обращения по дням» на чистом SVG: оси с подписями, точки; таблица-альтернатива — для экранных читалок. */
function LineChart({ title, days }: { title: string; days: DayCount[] }) {
  const { t, locale } = useI18n();
  const number = new Intl.NumberFormat(localeNames[locale], { maximumFractionDigits: 1 });
  const titleId = useId();
  const { ref, width } = useContainerWidth();
  const reveal = useRevealOnView<HTMLDivElement>();
  const max = Math.max(1, ...days.map(day => day.count));
  const plotWidth = Math.max(1, width - LINE.left - LINE.right), plotHeight = LINE.height - LINE.top - LINE.bottom;
  const x = (index: number) => LINE.left + (days.length > 1 ? (index / (days.length - 1)) * plotWidth : plotWidth / 2);
  const y = (value: number) => LINE.top + plotHeight - (value / max) * plotHeight;
  const ticks = [...new Set([0, Math.round(max / 2), max])];
  const baseline = LINE.top + plotHeight;
  const end = LINE.left + plotWidth;
  const points = days.map((day, index) => `${x(index)},${y(day.count)}`).join(' ');
  const labelCount = Math.max(2, Math.floor(plotWidth / 80));
  const labelEvery = Math.max(1, Math.ceil((days.length - 1) / labelCount));
  return <div ref={reveal} className="chart-motion"><div ref={ref}>
    <svg className="line-chart" role="img" aria-labelledby={titleId} viewBox={`0 0 ${width} ${LINE.height}`} preserveAspectRatio="xMinYMin meet">
    <title id={titleId}>{`${title}: ${days.map(day => `${shortDate(day.date, locale)} — ${number.format(day.count)}`).join(', ')}`}</title>
    {ticks.map(tick => <g key={tick}>
      <line className="chart-grid" x1={LINE.left} x2={end} y1={y(tick)} y2={y(tick)} />
      <text className="chart-tick" x={LINE.left - 8} y={y(tick)} textAnchor="end" dominantBaseline="middle">{number.format(tick)}</text>
    </g>)}
    <line className="chart-axis" x1={LINE.left} x2={end} y1={baseline} y2={baseline} />
    {days.map((day, index) => index !== days.length - 1 && (index % labelEvery !== 0 || days.length - 1 - index < labelEvery) ? null
      : <text key={day.date} className="chart-tick" x={x(index)} y={baseline + 18} textAnchor="middle">{shortDate(day.date, locale)}</text>)}
    <g className="line-series">
      {days.length > 1 && <polygon className="line-area" points={`${x(0)},${baseline} ${points} ${x(days.length - 1)},${baseline}`} />}
      <polyline className="line-path" points={points} />
      {days.map((day, index) => <circle key={day.date} data-point={day.date} className="line-point" cx={x(index)} cy={y(day.count)} r={days.length === 1 ? 3 : 2} />)}
    </g>
    <text className="chart-axis-title" x={LINE.left + plotWidth / 2} y={LINE.height - 6} textAnchor="middle">{t("Дата")}</text>
    <text className="chart-axis-title" x={14} y={LINE.top + plotHeight / 2} textAnchor="middle" transform={`rotate(-90 14 ${LINE.top + plotHeight / 2})`}>{t("Обращений")}</text>
    </svg>
  </div></div>;
}

function CountTable({ label, head, rows }: { label: string; head: string; rows: { key: string; name: string; count: number }[] }) {
  const { t, locale } = useI18n();
  const number = new Intl.NumberFormat(localeNames[locale], { maximumFractionDigits: 1 });
  return <table className="dashboard-table" aria-label={label}><thead><tr><th scope="col">{head}</th><th scope="col">{t("Количество")}</th></tr></thead>
    <tbody>{rows.map(row => <tr key={row.key}><th scope="row">{row.name}</th><td>{number.format(row.count)}</td></tr>)}</tbody></table>;
}

function Tile({ id, title, value, note, to, lead }: { lead?: boolean; id: string; title: string; value: ReactNode; note: string; to?: string }) {
  const content = <><h2 id={id}>{title}</h2><p className="metric-value">{value}</p><p className="muted">{note}</p></>;
  return <section className={lead ? 'metric-card lead-box' : 'metric-card'} aria-labelledby={id}>{to ? <Link className="metric-card-link" aria-label={title} to={to}>{content}</Link> : content}</section>;
}

export default function DashboardPage() {
  const revealPanel = useRevealOnView<HTMLElement>();
  const [showAllCategories, setShowAllCategories] = useState(false);
  const { t, locale } = useI18n();
  const number = new Intl.NumberFormat(localeNames[locale], { maximumFractionDigits: 1 });
  const { api, role } = useSession();
  const count = (value: number) => number.format(Math.round(value));
  const hourUnit = { ru: 'ч', en: 'h', kk: 'сағ' }[locale];
  const [params, setParams] = useSearchParams();
  const department = params.get('department')?.trim() ?? '';
  const categorySort = params.get('categorySort') === 'name' ? 'name' : 'count';
  const loadReference = useCallback(async () => requireData((await api.GET('/reference-data')).data), [api]);
  const reference = useResource(loadReference);
  const loadTrends = useCallback(async () => requireData((await api.GET('/analytics/trends', {
    params: { query: department ? { department } : {} },
  })).data), [api, department]);
  const result = useResource(loadTrends);
  const trends = result.data;
  const totals = trends?.totals;
  const empty = totals?.total === 0;
  const escalated = trends?.escalatedCount ?? escalatedCount(trends?.overdue ?? []);
  const inDepartment: Record<string, string> = department ? { departmentId: department } : {};
  const openQueue = `/queue?${new URLSearchParams({ status_group: 'open', ...inDepartment })}`;
  const overdueQueue = `/queue?${new URLSearchParams({ overdue: '1', ...inDepartment })}`;
  function updateParam(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  }
  const collator = new Intl.Collator(localeNames[locale]);
  const categoryRows = (trends?.byCategory ?? []).map(item => ({
    key: item.categoryId, name: referenceLabel(locale, 'category', item.categoryId, item.categoryName), count: item.count,
  })).sort((a, b) => (categorySort === 'count' ? b.count - a.count : 0)
    || collator.compare(a.name, b.name) || a.key.localeCompare(b.key));
  const visibleCategories = showAllCategories ? categoryRows : categoryRows.slice(0, 8);
  const departments = useShowAll((trends?.byDepartment ?? []).map(item => ({ label: referenceLabel(locale, 'department', item.departmentId, item.departmentName), value: item.count })));
  return <section className="section dashboard-page">
    <header className="dashboard-header">
      <div><p className="eyebrow">{t("Обзор обратной связи")}</p><h1>{t("Дашборд")}</h1>
        <p className="muted">{t("Как меняется нагрузка и какие обращения требуют внимания.")}</p></div>
      {reference.data && <label className="dashboard-department">{t("Подразделение")}<select value={department} onChange={event => updateParam('department', event.target.value)}>
        <option value="">{t("Все подразделения")}</option>
        {reference.data.departments.map(item => <option key={item.id} value={item.id}>{referenceLabel(locale, 'department', item.id, item.name)}</option>)}
      </select></label>}
    </header>
    {trends && <div className="dashboard-toolbar">
      <p className="muted">{t("Данные на")} <time dateTime={trends.generatedAt}>{dateLabel(trends.generatedAt, locale)}</time></p>
      <button onClick={result.reload}>{t("Обновить")}</button>
    </div>}
    {result.loading && <Loading label={t("Загрузка дашборда…")} />}
    {result.error && <LoadError message={result.error} retry={result.reload} retryAfter={result.retryAfter} />}
    {trends && totals && <>
      <CompletionSignal total={totals.total} closed={totals.closedCount} scope={department ? t("Выбранное подразделение") : undefined} />
      <div ref={revealPanel} className="dashboard-lead reveal-panel"><div className="dashboard-tiles">
        <Tile lead id="dash-overdue" title={t("Просрочено")} value={<CountUp value={totals.overdueCount} format={count} />} note={t("Срок прошёл, решения нет")} to={role === 'manager' ? overdueQueue : undefined} />
        <Tile id="dash-open" title={t("Открытых")} value={<CountUp value={totals.openCount} format={count} />} note={`${t("Закрыто")} ${number.format(totals.closedCount)}`}
          to={role === 'manager' ? openQueue : undefined} />
        <Tile id="dash-total" title={t("Всего обращений")} value={<CountUp value={totals.total} format={count} />} note={t("С учётом закрытых")} />
        <Tile id="dash-resolution" title={t("Среднее время решения")} value={totals.averageResolutionHours === null ? t("Нет закрытых") : <CountUp value={totals.averageResolutionHours} format={value => number.format(value) + ' ' + hourUnit} />}
          note={t("От подачи до закрытия")} />
      </div>
      {escalated > 0 && <p role="status" className="escalation-summary"><strong>{t("Требуют эскалации: {count}", { count: number.format(escalated) })}</strong> {t("Долгое отсутствие действий до срока или просрочка от двух суток: вопрос передаётся руководителю направления, просрочка от пяти суток — администратору. Уровень показан в очереди обращений.")}{role === 'manager' && <> <Link to={openQueue}>{t("Открыть очередь")}</Link></>}</p>}
      </div>
      {empty && <p className="summary-empty" role="status">{t("Обращений пока нет — графики появятся после первой подачи.")}</p>}
    </>}
    {/* Две независимые колонки: короткая панель не оставляет пустоты рядом с длинной. Каждую панель можно свернуть. */}
    <div className="dashboard-columns">
      <div className="dashboard-column">
        {trends && totals && <CollapsiblePanel id="dashboard-overdue" panelRef={revealPanel} className="dashboard-panel dashboard-overdue reveal-panel" title={t("Просроченные")}
          badge={<span className="dashboard-panel-count" aria-hidden="true">{number.format(totals.overdueCount)}</span>}>
          {trends.overdue.length === 0 ? <p>{t("Просроченных обращений нет.")}</p>
            : <><OverdueScale /><ul className="overdue-list" aria-label={t("Просроченные обращения")}>{trends.overdue.map(item => <li key={item.id}>
              <div className="overdue-info">
                {role === 'manager' ? <Link to={`/queue/${encodeURIComponent(item.id)}`}>{item.number}</Link> : <span className="overdue-number">{item.number}</span>}
                <span className="muted">{referenceLabel(locale, 'category', item.categoryId, item.categoryName)}{escalatedByInactivity(item) && <> · {t("нет действий")}</>}</span>
              </div>
              <OverdueRuler hours={item.overdueHours} />
              <div className="overdue-meta"><EscalationBadge level={item.escalationLevel} />
                <span className="overdue-hours"><span className="visually-hidden">{t("просрочено на")} </span>{number.format(Math.round(item.overdueHours))} {t("ч")}</span></div>
            </li>)}</ul></>}
          {role !== 'manager' && trends.overdue.length > 0 && <p className="muted">{t("Карточки открывает руководитель в очереди обращений.")}</p>}
        </CollapsiblePanel>}
        <ImpactPanel />
        <ProblemsPanel />
      </div>
      <div className="dashboard-column">
        {trends && !empty && <CollapsiblePanel id="dashboard-days" panelRef={revealPanel} className="dashboard-panel reveal-panel" title={t("Обращения по дням")}>
          <p className="muted">{t("Последние 14 дней, UTC.")}</p>
          <figure className="dashboard-chart"><LineChart title={t("Обращения по дням")} days={trends.byDay} /></figure>
          <div className="visually-hidden"><CountTable label={t("Обращения по дням")} head={t("Дата")} rows={trends.byDay.map(day => ({ key: day.date, name: shortDate(day.date, locale), count: day.count }))} /></div>
        </CollapsiblePanel>}
        {trends && !empty && <CollapsiblePanel id="dashboard-departments" panelRef={revealPanel} className="dashboard-panel reveal-panel" title={t("По подразделениям")}>
          <figure className="dashboard-chart"><ChartHeader label={t("Подразделение")} value={t("Количество")} /><BarChart title={t("Обращения по подразделениям")} bars={departments.visible} /></figure>
          {departments.more && <ShowAllButton all={departments.all} toggle={departments.toggle} label={{ more: t("Показать все"), less: t("Свернуть") }} />}
          <div className="visually-hidden"><CountTable label={t("Обращения по подразделениям")} head={t("Подразделение")} rows={trends.byDepartment.map(item => ({ key: item.departmentId, name: referenceLabel(locale, 'department', item.departmentId, item.departmentName), count: item.count }))} /></div>
        </CollapsiblePanel>}
        {trends && !empty && <CollapsiblePanel id="dashboard-categories" panelRef={revealPanel} className="dashboard-panel reveal-panel" title={t("По категориям")}>
          <label className="dashboard-category-sort">{t("Сортировка категорий")}<select value={categorySort} onChange={event => updateParam('categorySort', event.target.value)}>
            <option value="count">{t("По числу обращений")}</option><option value="name">{t("По алфавиту")}</option>
          </select></label>
          <figure className="dashboard-chart"><ChartHeader label={t("Категория")} value={t("Количество")} /><BarChart title={t("Обращения по категориям")} bars={visibleCategories.map(item => ({ label: item.name, value: item.count }))} /></figure>
          <div className="visually-hidden"><CountTable label={t("Обращения по категориям")} head={t("Категория")} rows={visibleCategories} /></div>
          {categoryRows.length > 8 && <button type="button" className="dashboard-show-categories" onClick={() => setShowAllCategories(all => !all)}>{showAllCategories ? t("Свернуть") : t("Показать все")}</button>}
        </CollapsiblePanel>}
      </div>
    </div>
    <WeeklyDigest department={department} />
  </section>;
}
