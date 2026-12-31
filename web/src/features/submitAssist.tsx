import { referenceLabel, useI18n } from '../i18n';
import { useEffect, useRef, useState } from 'react';
import type { ApiClient, components } from '../api/client';
import { requireData, retryAfterOf, useCooldown } from './data';
import { SourceBadge } from './sourceBadge';
import { StatusBadge } from './complaint';

/**
 * Помощники формы подачи (#128, идея #83): похожие обращения и «Подсказать категорию».
 * Оба ответа вспомогательные: любая ошибка только показывает сообщение и никогда не блокирует отправку.
 */
type Similar = components['schemas']['SimilarComplaint'];
type Source = components['schemas']['CategorySuggestion']['source'];
type Category = { id: string; name: string };
type Suggestion = { kind: 'found'; category: Category; source: Source } | { kind: 'none' } | { kind: 'failed'; message: string };

export const SIMILAR_DELAY_MS = 500;
export const MIN_TEXT_LENGTH = 10;

const sourceBadge: Record<Source, { label: string; hint: string }> = {
  rules: { label: 'Правила (без ИИ)', hint: 'простые локальные правила, не живая модель' },
  llm: { label: 'ИИ', hint: 'ответ живой модели; проверьте категорию сами' },
  none: { label: 'Правила (без ИИ)', hint: 'простые локальные правила, не живая модель' },
};

export function useSubmitAssist(options: { api: ApiClient; description: string; categories: readonly Category[]; categoryId: string; setCategory: (id: string) => void }) {
  const { api, description, categories, categoryId, setCategory } = options;
  const [similar, setSimilar] = useState<Similar[]>([]);
  const [suggestion, setSuggestion] = useState<Suggestion>();
  const [suggesting, setSuggesting] = useState(false);
  const cooldown = useCooldown();
  const cooldownRef = useRef(cooldown);
  cooldownRef.current = cooldown;
  const text = description.trim();
  const ready = text.length > MIN_TEXT_LENGTH;
  const currentCategory = useRef(categoryId);
  const generation = useRef(0);

  useEffect(() => { currentCategory.current = categoryId; }, [categoryId]);
  useEffect(() => {
    setSuggestion(undefined);
    return () => { generation.current += 1; };
  }, [api, text]);

  useEffect(() => {
    if (!ready) { setSimilar([]); return; }
    let active = true;
    const timer = setTimeout(() => {
      if (cooldownRef.current.active) return;
      api.POST('/complaints/similar', { body: { text } })
        .then(result => { if (active) setSimilar((result.data?.items ?? []).slice(0, 3)); })
        .catch(error => {
          if (!active) return;
          setSimilar([]);
          const wait = retryAfterOf(error);
          if (wait) cooldownRef.current.start(wait);
        });
    }, SIMILAR_DELAY_MS);
    return () => { active = false; clearTimeout(timer); };
  }, [api, text, ready]);

  async function suggest() {
    if (!text || suggesting || cooldown.active) return;
    const requestedGeneration = generation.current;
    setSuggesting(true);
    try {
      const data = requireData((await api.POST('/complaints/suggest-category', { body: { text } })).data);
      if (requestedGeneration !== generation.current) return;
      const found = data.category && categories.find(item => item.id === data.category!.id);
      if (!found) { setSuggestion({ kind: 'none' }); return; }
      setSuggestion({ kind: 'found', category: { id: found.id, name: found.name }, source: data.source });
      if (!currentCategory.current) setCategory(found.id);
    } catch (error) {
      if (requestedGeneration !== generation.current) return;
      const wait = retryAfterOf(error);
      if (wait) cooldown.start(wait);
      setSuggestion({ kind: 'failed', message: wait ? '' : 'Подсказка сейчас недоступна, выберите категорию вручную.' });
    } finally { setSuggesting(false); }
  }

  return { similar, suggestion, suggesting, cooldown, suggest, canSuggest: Boolean(text) };
}

export function SimilarList({ items }: { items: Similar[] }) {
  const { t, locale } = useI18n();
  if (!items.length) return null;
  return <div className="similar-box"><p className="field-hint">{t("Похожие обращения: возможно, вопрос уже подавали.")}</p>
    <ul className="similar-list" aria-label={t("Похожие обращения")}>{items.map(item => <li key={item.id}>
      <span className="complaint-number">{item.number}</span> <span>{referenceLabel(locale, 'category', item.categoryId, item.categoryName)}</span> <StatusBadge status={item.status} />
    </li>)}</ul></div>;
}

export function SuggestionNote({ assist, categoryId, categoryName, apply }: { assist: ReturnType<typeof useSubmitAssist>; categoryId: string; categoryName: string | undefined; apply: (id: string) => void }) {
  const { t, locale } = useI18n();
  const { suggestion, cooldown } = assist;
  if (!suggestion && !cooldown.active) return null;
  let body: React.ReactNode = null;
  if (cooldown.active) body = cooldown.message;
  else if (suggestion?.kind === 'failed') body = t(suggestion.message);
  else if (suggestion?.kind === 'none') body = t('Подходящей категории не нашлось, выберите её вручную.');
  else if (suggestion?.kind === 'found') {
    const { category, source } = suggestion;
    const badge = sourceBadge[source];
    const suggestedName = referenceLabel(locale, 'category', category.id, category.name);
    body = <>
      <SourceBadge label={badge.label} hint={badge.hint} /> {t("Подсказка:")} <strong>{suggestedName}</strong>.
      {categoryId === category.id
        ? t(" Эта категория уже выбрана.")
        : <> {t("Выбрана другая категория")}{categoryName ? ` («${referenceLabel(locale, 'category', categoryId, categoryName)}»)` : ''}{t(", мы её не меняли.")} <button type="button" onClick={() => apply(category.id)}>{t("Применить:")} {suggestedName}</button></>}
    </>;
  }
  return <div className="suggestion-note" role="status" aria-label={t("Подсказка категории")}>{body}</div>;
}
