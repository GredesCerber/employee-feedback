import { useI18n } from '../../src/i18n';

/** Демо не должно выглядеть сайтом компании из задания хакатона, поэтому название в нём условное. */
export function useBrandName(): string {
  const { locale } = useI18n();
  return { ru: 'Демо-компания', en: 'Demo company', kk: 'Демо-компания' }[locale];
}
