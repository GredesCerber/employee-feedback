import { describe, expect, it } from 'vitest';
import { answerQualityHints, completenessHints } from '../src/features/qualityHints';

describe('проверка качества ответа', () => {
  it('молчит на пустом тексте и хвалит развёрнутый ответ', () => {
    expect(answerQualityHints('', 'rejected', '')).toEqual([]);
    expect(answerQualityHints('Мы обновили регламент закупок, новая версия доступна в разделе документов и будет проверена до пятницы.', 'implemented', '')).toEqual([]);
  });
  it('ловит короткий ответ, общую причину отказа и отсутствие следующего шага', () => {
    expect(answerQualityHints('Нельзя.', 'rejected', '')).toEqual(expect.arrayContaining([
      expect.stringContaining('слишком короткий'), expect.stringContaining('Причина отказа')]));
    expect(answerQualityHints('Отказываем, потому что это противоречит политике закупок компании.', 'rejected', '')).toEqual([]);
    expect(answerQualityHints('Мы изменили порядок согласования заявок в системе.', 'implemented', '')).toEqual([expect.stringContaining('следующий шаг')]);
    expect(answerQualityHints('Мы изменили порядок согласования заявок в системе.', 'implemented', 'Сообщить отделам')).toEqual([]);
  });
});

describe('помощник полноты обращения', () => {
  it('ничего не говорит о слишком коротком черновике', () => expect(completenessHints('Печать', '')).toEqual([]));
  it('просит пример, частоту и ожидаемый результат', () => {
    expect(completenessHints('Не работает принтер на этаже.', '')).toHaveLength(3);
    expect(completenessHints('Каждую неделю в бухгалтерии не работает принтер на третьем этаже, заявки приходится печатать в другом офисе. Нужно починить.', '')).toEqual([]);
    expect(completenessHints('Не работает принтер на этаже.', 'Заменить картридж')).toHaveLength(2);
  });
});
