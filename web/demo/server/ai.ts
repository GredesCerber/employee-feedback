import { adviceByRules } from '../../../api/src/ai/advice.js';
import { templateDigest } from '../../../api/src/ai/digest.js';
import type { AiProvider } from '../../../api/src/ai/provider.js';
import { suggestByRules } from '../../../api/src/ai/rules.js';
import type { TextTranslator } from '../../../api/src/ai/translate.js';
import { MIN_SUGGESTION_LENGTH } from '../../../api/src/discovery.js';
import ru from '../../../tests/fixtures/complaints.json';
import en from '../../../tests/fixtures/complaints.en.json';
import kk from './complaints.kk.json';

/** Те же запасные правила, по которым программа отвечает без ключей ИИ. Модель не вызывается никогда. */
export const demoAi: AiProvider = {
  llmEnabled: false, model: 'rules', providers: [], timeoutMs: 0,
  async suggestCategory(text, references) {
    const category = text.trim().length < MIN_SUGGESTION_LENGTH ? null : suggestByRules(text, references);
    return category ? { category, source: 'rules' } : { category: null, source: 'none' };
  },
  async summarize(facts) { return templateDigest(facts); },
  async advise(context) { return { options: adviceByRules(context), source: 'rules' }; },
};

const notes = {
  ru: 'Демо: этот перевод подготовлен заранее, ИИ не вызывался.',
  en: 'Demo: this translation was prepared in advance, no AI was called.',
  kk: 'Демо: бұл аударма алдын ала дайындалған, ЖИ шақырылған жоқ.',
};
const catalogs = { ru, en, kk };

/** Переводы готовы только для вымышленных обращений; на своём тексте посетитель увидит «перевод недоступен». */
export const demoTranslator: TextTranslator = {
  enabled: true,
  async translate(text, targetLocale) {
    for (const rows of Object.values(catalogs)) for (const field of ['description', 'nextAction'] as const) {
      const index = rows.findIndex(row => row[field] === text);
      if (index >= 0) return `${catalogs[targetLocale][index][field]}\n\n${notes[targetLocale]}`;
    }
    throw new Error('No prepared translation');
  },
};
