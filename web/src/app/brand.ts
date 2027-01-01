import { useI18n } from '../i18n';

/** Название организации в шапке и на экране входа. Демо-сборка подставляет вместо этого файла своё, условное. */
export function useBrandName(): string {
  const { t } = useI18n();
  return t('Модус Трейд');
}
