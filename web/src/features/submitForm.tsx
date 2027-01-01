import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import type { components } from '../api/client';
import { typeLabels } from './complaint';
import { referenceLabel, useI18n } from '../i18n';
import './submitForm.css';

/**
 * Части формы подачи (#312 A3, A4): счётчик символов и карточки категорий с примерами.
 * Лимиты совпадают с contracts/api.yaml → CreateComplaint (description, proposedSolution: maxLength 5000);
 * тест web/tests/submit-form-ux.test.tsx сверяет их с контрактом.
 */
export const SUBMIT_LIMITS = { description: 5000, proposedSolution: 5000 } as const;
/** С этой доли лимита счётчик переходит в состояние предупреждения. */
export const COUNTER_WARNING_RATIO = 0.9;

export function counterWarning(length: number, max: number): boolean {
  return length >= Math.floor(max * COUNTER_WARNING_RATIO);
}

/** Видимый счётчик «n / max». Связывается с полем через aria-describedby по id. */
export function CharCounter({ id, length, max }: { id: string; length: number; max: number }) {
  const { t } = useI18n();
  const warning = counterWarning(length, max);
  return <p id={id} className={`char-counter${warning ? ' is-warning' : ''}`} data-state={warning ? 'warning' : 'ok'}>
    <span>{length} / {max}</span>
    {warning && <span className="char-counter-left"> · {t('Осталось символов: {n}', { n: Math.max(0, max - length) })}</span>}
    <span className="visually-hidden" aria-live="polite">{warning ? t('Текст близок к лимиту: не больше {max} символов.', { max }) : ''}</span>
  </p>;
}

export const SUBMIT_STEPS = ['Что случилось', 'Категория', 'Проверка и отправка'] as const;
export type SubmitStep = 1 | 2 | 3;

/** Ход по форме: на любой шаг можно перейти сразу, заполненные отмечены. */
export function SubmitSteps({ step, done, onSelect }: { step: SubmitStep; done: readonly boolean[]; onSelect: (step: SubmitStep) => void }) {
  const { t } = useI18n();
  return <ol className="submit-steps" aria-label={t('Шаги формы')}>{SUBMIT_STEPS.map((label, index) => {
    const number = index + 1 as SubmitStep;
    return <li key={label}><button type="button" className={done[index] ? 'is-done' : undefined} aria-current={step === number ? 'step' : undefined} onClick={() => onSelect(number)}>
      <span className="submit-step-number" aria-hidden="true">{done[index] && step !== number ? '✓' : number}</span>
      <span>{t(label)}{done[index] && <span className="visually-hidden">, {t('заполнено')}</span>}</span>
    </button></li>;
  })}</ol>;
}

type ComplaintType = components['schemas']['ComplaintType'];
const TYPES: readonly ComplaintType[] = ['problem', 'suggestion', 'praise'];

/** Тип обращения: три варианта видны сразу. */
export function TypeChoice({ value, onChange }: { value: ComplaintType; onChange: (type: ComplaintType) => void }) {
  const { t } = useI18n();
  return <fieldset className="type-choice"><legend>{t('Тип обращения')}</legend>
    <div>{TYPES.map((type, index) => <label key={type} className={value === type ? 'is-selected' : undefined}>
      <input id={index === 0 ? 'complaint-type' : undefined} type="radio" name="complaint-type" value={type} checked={value === type} onChange={() => onChange(type)} />{t(typeLabels[type])}
    </label>)}</div>
  </fieldset>;
}

/** Короткие примеры живыми словами по id категории из seed. Категории без примера доступны в списке «Категория». */
export const CATEGORY_EXAMPLES: Record<string, string> = {
  cross_department: 'Заявки между отделами приходят без нужных данных',
  transparency: 'Непонятно, на какой стадии проект',
  catalog: 'Одно изделие в материалах называют по-разному',
  training: 'Нужно занятие по новой товарной линейке',
  documents: 'Неясно, у кого сейчас документ на согласовании',
  regulations: 'Нет пошаговой памятки для операции',
  it: 'Одни и те же данные вводим в разные системы',
  mentoring: 'Новичку не хватает разбора типовых ошибок',
  contracts: 'Непонятно, кто готовит приложение к договору',
  tasks: 'Задачу закрыли, не дождавшись подтверждения',
  responsiveness: 'Смежный отдел долго отвечает на срочный запрос',
  communication: 'Обсуждения разбросаны по разным каналам',
  projects: 'Состав оборудования изменили, а спецификацию — нет',
  resources: 'Не видно загрузки проектной группы',
  task_definition: 'Поручение пришло без срока и ожидаемого результата',
  environment: 'Негде сделать короткий перерыв',
  document_storage: 'Трудно найти актуальную редакцию инструкции',
  results: 'Не видно, какие улучшения уже сделаны',
};

/** Ещё 1–2 примера на карточку (#314): вместе с первым их 2–3. */
export const CATEGORY_MORE_EXAMPLES: Record<string, string[]> = {
  cross_department: ['Соседний отдел не предупредил об изменении заказа', 'Непонятно, кто передаёт работу следующему отделу'],
  transparency: ['О решении по заявке узнали случайно'],
  catalog: ['В карточке товара устарели характеристики'],
  training: ['Не хватает инструкции по новой программе'],
  documents: ['Счёт долго ждёт подписи'],
  regulations: ['Два регламента требуют разного'],
  it: ['Программа зависает при сохранении'],
  mentoring: ['Не у кого спросить о сложном случае'],
  contracts: ['Договор согласуют заново из-за мелкой правки'],
  tasks: ['Приоритеты меняются без предупреждения'],
  responsiveness: ['Неизвестно, получил ли коллега запрос'],
  communication: ['Об изменении сроков узнаём последними'],
  projects: ['Не назначен ответственный за этап проекта'],
  resources: ['Не хватает оборудования для проверки заказа'],
  task_definition: ['Задачу поставили устно и по-разному поняли'],
  environment: ['На рабочем месте шумно или душно'],
  document_storage: ['Шаблоны лежат в нескольких папках'],
  results: ['Непонятно, что изменилось после предложения'],
};

type Category = { id: string; name: string };
/** Сколько карточек видно, пока список свёрнут. Выбранная и подсказанная видны всегда. */
export const CATEGORY_CARDS_COLLAPSED = 6;

/**
 * Карточки категорий — радиогруппа (стрелки переключают выбор). Значение общее со списком «Категория»,
 * который остаётся запасным вариантом. Подсказанная категория выделяется рамкой и меткой.
 */
export function CategoryCards({ categories, value, suggestedId, onChange }: {
  categories: readonly Category[]; value: string; suggestedId?: string; onChange: (id: string) => void;
}) {
  const { t, locale } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const cards = categories.filter(category => CATEGORY_EXAMPLES[category.id]);
  // #314: ссылка с главной (/submit#category-cards) приводит сразу к карточкам.
  const fieldset = useRef<HTMLFieldSetElement>(null);
  const { hash } = useLocation();
  const wanted = hash === '#category-cards' && cards.length > 0;
  useEffect(() => {
    if (!wanted) return;
    fieldset.current?.focus({ preventScroll: true });
    fieldset.current?.scrollIntoView?.({ block: 'start' });
  }, [wanted]);
  if (!cards.length) return null;
  const collapsible = cards.length > CATEGORY_CARDS_COLLAPSED;
  return <fieldset ref={fieldset} id="category-cards" tabIndex={-1} className="category-cards" aria-describedby="category-cards-hint">
    <legend>{t('На что похожа ситуация?')}</legend>
    <p className="field-hint" id="category-cards-hint">{t('Выберите карточку или категорию из полного списка ниже.')}</p>
    <div className="category-cards-grid" id="category-cards-grid">
      {cards.map((category, index) => {
        const selected = value === category.id;
        const suggested = suggestedId === category.id;
        const hidden = collapsible && !expanded && index >= CATEGORY_CARDS_COLLAPSED && !selected && !suggested;
        return <label key={category.id} className={`category-card${selected ? ' is-selected' : ''}${suggested ? ' is-suggested' : ''}`} data-category={category.id} hidden={hidden}>
          <input type="radio" name="category-card" value={category.id} checked={selected} onChange={() => onChange(category.id)} />
          <span className="category-card-body">
            <span className="category-card-name">{referenceLabel(locale, 'category', category.id, category.name)}</span>
            {[CATEGORY_EXAMPLES[category.id]!, ...(CATEGORY_MORE_EXAMPLES[category.id] ?? [])].map(example =>
              <span key={example} className="category-card-example">{t(example)}</span>)}
            {suggested && <span className="category-card-tag">{t('Предложено подсказкой')}</span>}
          </span>
        </label>;
      })}
    </div>
    {collapsible && <button type="button" className="category-cards-toggle" aria-expanded={expanded} aria-controls="category-cards-grid" onClick={() => setExpanded(value => !value)}>
      {expanded ? t('Свернуть') : t('Показать все категории ({n})', { n: cards.length })}
    </button>}
  </fieldset>;
}
