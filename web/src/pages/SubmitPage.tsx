import { referenceLabel, useI18n } from '../i18n';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { Link, useLocation, useNavigationType, useSearchParams } from 'react-router-dom';
import { useSession } from '../app/session';
import { ApiError } from '../api/client';
import { errorMessage, requireData, retryAfterOf, useCooldown, useResource } from '../features/data';
import { Loading, LoadError, typeLabels } from '../features/complaint';
import type { Complaint } from '../features/complaint';
import { AnonymousBadge } from '../features/complaintMeta';
import { CopyNumber, WhatNext } from '../features/complaintFollowUp';
import { SimilarList, SuggestionNote, useSubmitAssist } from '../features/submitAssist';
import { MapPicker, type LocationPoint } from '../features/MapPicker';
import { clearDraft, readDraft, writeDraft } from '../features/submitDraft';
import { CompletenessHints } from '../features/qualityHints';
import { CategoryCards, CharCounter, SUBMIT_LIMITS, SubmitSteps, TypeChoice, type SubmitStep } from '../features/submitForm';

const mapCopy = {
  ru: { title: 'Указать место на карте — необязательно', invalid: 'Проверьте широту и долготу или очистите координаты.', privacy: 'Точное место может косвенно указать на автора анонимного обращения.', selected: 'Точка выбрана' },
  en: { title: 'Add a location on the map — optional', invalid: 'Check the latitude and longitude or clear the coordinates.', privacy: 'An exact location may indirectly identify the author of an anonymous request.', selected: 'Location selected' },
  kk: { title: 'Картада орынды белгілеу — міндетті емес', invalid: 'Ендік пен бойлықты тексеріңіз немесе координаттарды тазалаңыз.', privacy: 'Нақты орын анонимді өтініш авторын жанама түрде танытуы мүмкін.', selected: 'Орын белгіленді' },
};

import '../styles/feedback-layout.css';

const fieldIds: Record<string, string> = { categoryId: 'category', description: 'description', proposedSolution: 'solution', type: 'complaint-type' };
const fieldSteps: Record<string, SubmitStep> = { type: 1, description: 1, categoryId: 2, proposedSolution: 3, location: 3 };
const fieldOrder = ['type', 'description', 'categoryId', 'proposedSolution', 'location'];
function focusFirstInvalid(errors: Record<string, string>) {
  const first = fieldOrder.find(field => errors[field]);
  if (first === 'location') {
    // Поля координат лежат в сворачиваемом блоке: в закрытом фокус поставить нельзя.
    const map = document.getElementById('complaint-location') as HTMLDetailsElement | null;
    if (map) map.open = true;
    map?.querySelector('input')?.focus();
  } else if (first) document.getElementById(fieldIds[first]!)?.focus();
}

const describedBy = (...ids: (string | false | undefined)[]) => ids.filter(Boolean).join(' ') || undefined;

/** Черновик хранится отдельно для каждого пользователя (#312 A2): при смене пользователя форма монтируется заново со своим черновиком. */
export default function SubmitPage() {
  const { userId } = useSession();
  return <SubmitForm key={userId} userId={userId} />;
}

function SubmitForm({ userId }: { userId: string }) {
  const { t, locale } = useI18n();
  const mapLabels = mapCopy[locale];
  const { api } = useSession();
  const [draft] = useState(() => readDraft(userId));
  const [draftRestored, setDraftRestored] = useState(Boolean(draft));
  const [mapKey, setMapKey] = useState(0);
  const load = useCallback(async () => requireData((await api.GET('/reference-data')).data), [api]);
  const reference = useResource(load);
  const [searchParams] = useSearchParams();
  const urlType = searchParams.get('type');
  const { key: visit, hash } = useLocation();
  const navigationType = useNavigationType();
  // Ссылка «по примерам» ведёт к карточкам; при перезагрузке и «Назад» важнее шаг, на котором человек остановился.
  const toCards = hash === '#category-cards' && !(navigationType === 'POP' && draft);
  // Все шаги остаются на странице, неактивные скрыты: введённое, точка на карте и подсказки не теряются при переходе.
  const [step, setStep] = useState<SubmitStep>(toCards ? 2 : (draft?.step as SubmitStep | undefined) ?? 1);
  const stepHeading = useRef<Record<number, HTMLLegendElement | null>>({});
  useEffect(() => { if (toCards) setStep(2); }, [toCards, visit]);
  /** Открыть шаг и поставить фокус на его заголовок: с клавиатуры и в программе чтения экрана сразу ясно, где человек. */
  function openStep(next: SubmitStep) {
    flushSync(() => setStep(next));
    stepHeading.current[next]?.focus();
  }
  function showErrors(found: Record<string, string>) {
    const first = fieldOrder.find(field => found[field]);
    flushSync(() => { setErrors(found); if (first) setStep(fieldSteps[first]!); });
    focusFirstInvalid(found);
  }
  const [type, setType] = useState<Complaint['type']>(urlType === 'suggestion' || urlType === 'praise' || urlType === 'problem' ? urlType : draft?.type ?? 'problem');
  const [categoryId, setCategory] = useState(draft?.categoryId ?? '');
  const [description, setDescription] = useState(draft?.description ?? '');
  const [solution, setSolution] = useState(draft?.solution ?? '');
  const chosenCategory = reference.data?.categories.find(item => item.id === categoryId);
  const dueText = chosenCategory && t("Срок первого ответа по выбранной категории: {count} календарных дней от подачи.", { count: chosenCategory.dueInDays });
  const [anonymous, setAnonymous] = useState(draft?.anonymous ?? false);
  const [point, setPoint] = useState<LocationPoint | undefined>(draft?.location);
  const [mapOpen, setMapOpen] = useState(false);
  const [mapLoaded, setMapLoaded] = useState(false);
  const [locationValid, setLocationValid] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const cooldown = useCooldown();
  function clearFieldError(field: string) {
    setErrors(current => {
      if (!(field in current)) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }
  function chooseCategory(value: string) {
    setCategory(value);
    if (value) clearFieldError('categoryId');
  }
  const assist = useSubmitAssist({ api, description, categories: reference.data?.categories ?? [], categoryId, setCategory: chooseCategory });
  const [created, setCreated] = useState<Complaint>();
  const resultHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (created) resultHeading.current?.focus(); }, [created]);
  useEffect(() => {
    if (created) return;
    writeDraft(userId, { type, categoryId, description, solution, anonymous, ...(point ? { location: point } : {}), ...(step > 1 ? { step } : {}) });
  }, [userId, created, type, categoryId, description, solution, anonymous, point, step]);

  function resetDraft() {
    clearDraft(userId);
    setType('problem'); setCategory(''); setDescription(''); setSolution('');
    setAnonymous(false); setPoint(undefined); setLocationValid(true);
    setErrors({}); setFailure(''); setDraftRestored(false); setMapKey(key => key + 1);
    if (!created) flushSync(() => setStep(1)); else setStep(1);
    document.getElementById('description')?.focus();
  }

  // «Новое обращение» в меню ведёт на этот же адрес: после отправки показываем пустую форму, а не прежний итог.
  // POP — это «Перейти к содержимому» (#main): номер обращения остаётся на экране.
  const shownVisit = useRef(visit);
  useEffect(() => {
    if (shownVisit.current === visit) return;
    shownVisit.current = visit;
    if (created && navigationType !== 'POP') { setCreated(undefined); resetDraft(); }
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Пауза после частых запросов мешает только отправке, а не переходу между шагами.
    if (lock.current || (step === 3 && cooldown.active)) return;
    const nextErrors: Record<string, string> = {};
    if (!description.trim()) nextErrors.description = 'Опишите проблему или предложение.';
    if (!categoryId) nextErrors.categoryId = 'Выберите категорию.';
    if (!locationValid) nextErrors.location = mapLabels.invalid;
    setFailure('');
    if (step < 3) {
      // «Далее» проверяет только свой шаг; всё вместе проверяется при отправке.
      const own = Object.fromEntries(Object.entries(nextErrors).filter(([field]) => fieldSteps[field] === step));
      if (Object.keys(own).length) showErrors(own); else openStep(step + 1 as SubmitStep);
      return;
    }
    if (Object.keys(nextErrors).length) { showErrors(nextErrors); return; }
    setErrors({});
    lock.current = true; setBusy(true);
    try {
      const result = await api.POST('/complaints', { body: {
        type, categoryId, description: description.trim(),
        ...(anonymous ? { anonymous: true } : {}),
        ...(point ? { location: point } : {}),
        ...(solution.trim() ? { proposedSolution: solution.trim() } : {}),
      } });
      const complaint = requireData(result.data);
      clearDraft(userId);
      setCreated(complaint);
    } catch (error) {
      const wait = retryAfterOf(error);
      if (wait) cooldown.start(wait);
      setFailure(wait ? '' : errorMessage(error));
      if (error instanceof ApiError) {
        const serverErrors = Object.fromEntries((error.details ?? []).map(item => [item.field, item.message]));
        showErrors(serverErrors);
      }
    } finally { lock.current = false; setBusy(false); }
  }

  const announcement = <p className="visually-hidden" aria-live="polite">{created ? (locale === 'en' ? `Complaint ${created.number} registered.` : locale === 'kk' ? `${created.number} өтініші тіркелді.` : `Обращение ${created.number} зарегистрировано.`) : ''}</p>;

  if (created) return <><section className="section">
    <p className="eyebrow">{t("Отправлено")}</p><h1 ref={resultHeading} tabIndex={-1}>{t("Обращение зарегистрировано")}</h1>
    <div className="registration-row lead-box"><p className="registration-number" id="registration-number">{created.number}</p><CopyNumber number={created.number} targetId="registration-number" /></div>{(created.anonymous ?? anonymous) && <p><AnonymousBadge /></p>}
    <WhatNext item={created} reference={reference.data} />
    <div className="actions"><Link className="primary-link" to={`/my/${created.id}`}>{t("Открыть обращение")}</Link><Link to="/my">{t("К моим обращениям")}</Link></div>
  </section>{announcement}</>;

  return <><section className="section submit-page"><p className="eyebrow">{t("Обратная связь")}</p><h1>{t("Новое обращение")}</h1>
    <p className="muted">{t("Сообщите о проблеме или предложите улучшение. Обращение видят вы, руководители и администраторы.")} {t("Имя можно скрыть на последнем шаге.")}</p>
    {reference.loading && <Loading label={t("Загрузка категорий…")} />}
    {reference.error && <LoadError message={reference.error} retry={reference.reload} retryAfter={reference.retryAfter} />}
    {reference.data && <div className="submit-layout"><form onSubmit={submit} noValidate className="complaint-form">
      {draftRestored && <div className="draft-note" role="status">
        <span>{t("Черновик восстановлен")}</span>
        <button type="button" onClick={resetDraft}>{t("Очистить")}</button>
      </div>}
      <SubmitSteps step={step} done={[Boolean(description.trim()), Boolean(categoryId), false]} onSelect={openStep} />
      <fieldset className="form-block" data-block="what" hidden={step !== 1}>
        <legend ref={element => { stepHeading.current[1] = element; }} tabIndex={-1}>{t("Что случилось")}</legend>
        <TypeChoice value={type} onChange={setType} />
        <label htmlFor="description">{t("Описание")}</label><textarea id="description" value={description} onChange={event => {
          setDescription(event.target.value);
          if (event.target.value.trim()) clearFieldError('description');
        }} rows={6} maxLength={SUBMIT_LIMITS.description} required aria-invalid={Boolean(errors.description)} aria-describedby={describedBy('description-counter', errors.description && 'description-error')} />
        <CharCounter id="description-counter" length={description.length} max={SUBMIT_LIMITS.description} />
        {errors.description && <p id="description-error" role="alert" className="field-error">{t(errors.description)}</p>}
        <CompletenessHints description={description} solution={solution} />
        <SimilarList items={assist.similar} />
      </fieldset>
      <fieldset className="form-block" data-block="category" hidden={step !== 2}>
        <legend ref={element => { stepHeading.current[2] = element; }} tabIndex={-1}>{t("Категория")}</legend>
        <button type="button" className="suggest-button" disabled={!assist.canSuggest} aria-busy={assist.suggesting} aria-disabled={assist.cooldown.active || undefined} onClick={assist.suggest}>{t("Подсказать категорию")}</button>
        <SuggestionNote assist={assist} categoryId={categoryId} categoryName={reference.data.categories.find(item => item.id === categoryId)?.name}
          apply={id => { chooseCategory(id); document.getElementById('category')?.focus(); }} />
        <CategoryCards categories={reference.data.categories} value={categoryId} suggestedId={assist.suggestion?.kind === 'found' ? assist.suggestion.category.id : undefined} onChange={chooseCategory} />
        <label htmlFor="category">{t("Категория")}</label><select id="category" value={categoryId} onChange={event => chooseCategory(event.target.value)} required aria-invalid={Boolean(errors.categoryId)} aria-describedby={errors.categoryId ? 'category-error' : undefined}><option value="">{t("Выберите категорию")}</option>{reference.data.categories.map(category => <option key={category.id} value={category.id}>{referenceLabel(locale, 'category', category.id, category.name)}</option>)}</select>
        {errors.categoryId && <p id="category-error" role="alert" className="field-error">{t(errors.categoryId)}</p>}
        <p className="submit-guide-due" aria-live="polite">{dueText ?? t("Выберите категорию, чтобы увидеть срок")}</p>
      </fieldset>
      <fieldset className="form-block" data-block="send" hidden={step !== 3}>
        <legend ref={element => { stepHeading.current[3] = element; }} tabIndex={-1}>{t("Проверка и отправка")}</legend>
        <dl className="submit-recap">
          <div><dt>{t(typeLabels[type])}</dt><dd className="submit-recap-text">{description.trim() || t("Описание не заполнено")}</dd>
            <button type="button" aria-label={t("Изменить описание")} onClick={() => openStep(1)}>{t("Изменить")}</button></div>
          <div><dt>{t("Категория")}</dt><dd>{chosenCategory ? referenceLabel(locale, 'category', chosenCategory.id, chosenCategory.name) : t("Категория не выбрана")}</dd>
            <button type="button" aria-label={t("Изменить категорию")} onClick={() => openStep(2)}>{t("Изменить")}</button></div>
        </dl>
        <label htmlFor="solution">{t("Предлагаемое решение")} <span className="optional">{t("(необязательно)")}</span></label><textarea id="solution" value={solution} onChange={event => setSolution(event.target.value)} rows={3} maxLength={SUBMIT_LIMITS.proposedSolution} aria-describedby="solution-counter" />
        <CharCounter id="solution-counter" length={solution.length} max={SUBMIT_LIMITS.proposedSolution} />
        <label className="checkbox-label"><input type="checkbox" checked={anonymous} onChange={event => setAnonymous(event.target.checked)} aria-describedby="anonymous-hint" />{t("Подать анонимно")}</label>
        <p id="anonymous-hint" className="field-hint">{t("Ответственный не видит автора, но по тексту автора могут узнать. Не указывайте лишних подробностей, по которым вас можно опознать.")}</p>
        <details id="complaint-location" className="optional-map" open={mapOpen} onToggle={event => { setMapOpen(event.currentTarget.open); if (event.currentTarget.open) setMapLoaded(true); }}>
          <summary>{mapLabels.title}{point ? ` · ${mapLabels.selected}` : ''}</summary>
          {mapLoaded && <MapPicker key={mapKey} value={point} onChange={setPoint} onValidityChange={valid => {
            setLocationValid(valid);
            if (valid) clearFieldError('location');
          }} />}
        </details>
        {anonymous && <p className="field-hint inline-note">{t("Анонимность скрывает ваше имя от ответственного. Точка на карте и подробности в тексте всё равно могут указать на вас: отмечайте место, только если оно важно для решения.")}</p>}
        {anonymous && point && <p className="field-hint">{mapLabels.privacy}</p>}
        {errors.location && <p role="alert" className="field-error">{errors.location}</p>}
      </fieldset>
      {(cooldown.active || failure) && <p role="alert" className="field-error">{cooldown.active ? cooldown.message : failure}</p>}
      <div className="submit-nav">
        {step > 1 && <button type="button" onClick={() => openStep(step - 1 as SubmitStep)}>{t("Назад")}</button>}
        {/* Разные key: это две кнопки. Второе нажатие двойного щелчка по «Далее» не отправляет обращение. */}
        {step < 3 ? <button key="next" className="primary-button" type="submit">{t("Далее")}</button>
          : <button key="send" className="primary-button" disabled={busy || cooldown.active} aria-busy={busy} type="submit" onClick={event => { if (event.detail > 1) event.preventDefault(); }}>{busy ? t("Отправка…") : t("Отправить обращение")}</button>}
      </div>
    </form><aside className="submit-guide" aria-labelledby="submit-guide-heading">
      <h2 id="submit-guide-heading">{t("Что будет дальше")}</h2>
      <ol>
        <li><strong>{t("Регистрация.")}</strong> {t("Вы получите номер обращения.")}</li>
        <li><strong>{t("Рассмотрение.")}</strong> {t("Ответственный изучит обращение и при необходимости задаст вопрос.")}</li>
        <li><strong>{t("Решение.")}</strong> {t("Итог и пояснение появятся в «Моих обращениях».")}</li>
      </ol>
    </aside></div>}
  </section>{announcement}</>;
}
