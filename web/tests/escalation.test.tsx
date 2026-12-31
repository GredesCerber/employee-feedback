import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { EscalationBadge, escalatedCount } from '../src/features/escalation';
import { catalog, notificationText, systemText } from '../src/i18n';

// #413: the level comes from the API; the browser only words it.
afterEach(cleanup);

describe('escalation level from the API', () => {
  it('names levels 1-3 and shows nothing for 0 or a missing field', () => {
    for (const [level, label] of [[1, 'Напоминание ответственному'], [2, 'Эскалация: руководитель направления'], [3, 'Эскалация: администратор']] as const) {
      render(<EscalationBadge level={level} />);
      expect(screen.getByText(label)).toBeTruthy();
      cleanup();
    }
    for (const level of [0, undefined]) expect(render(<EscalationBadge level={level} />).container.textContent).toBe('');
  });
  it('counts levels 2 and 3', () => {
    expect(escalatedCount([{}, { escalationLevel: 0 }, { escalationLevel: 1 }, { escalationLevel: 2 }, { escalationLevel: 3 }])).toBe(2);
  });
  it('translates the history event of a request returned to the fallback queue', () => {
    const text = 'Ответственный больше недоступен. Обращение в запасной очереди руководителя.';
    for (const locale of ['en', 'kk'] as const) expect(systemText(locale, text)).toBe(catalog[locale][text]);
    expect(systemText('en', text)).toContain('fallback queue');
  });
  it('translates the server texts in the history and in notifications', () => {
    const reasons = ['Срок рассмотрения истёк: напоминание ответственному.', 'Просрочка от 48 часов: эскалация руководителю направления.',
      'Просрочка от 120 часов: эскалация администратору.', 'Долго не было действий: эскалация руководителю направления.'];
    for (const locale of ['en', 'kk'] as const) {
      for (const reason of reasons) {
        expect(catalog[locale][reason]).toBeTruthy();
        expect(systemText(locale, reason)).not.toBe(reason);
      }
      for (const message of ['Обращение A-007 эскалировано руководителю направления.', 'Обращение A-007 эскалировано администратору.',
        'Обращение A-007 долго без действий: эскалировано руководителю направления.']) {
        const translated = notificationText(locale, message);
        expect(translated).toContain('A-007');
        expect(translated).not.toBe(message);
      }
    }
  });
});
