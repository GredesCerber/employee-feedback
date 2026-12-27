import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { I18nProvider } from '../src/i18n';
import { DeadlinePath, escalatedByInactivity, OverdueRuler } from '../src/features/DeadlineRuler';

const DAY = 86_400_000;
const created = Date.parse('2026-11-01T09:00:00Z');
const item = { createdAt: new Date(created).toISOString(), dueAt: new Date(created + 7 * DAY).toISOString(), status: 'in_review' as const, overdue: false };
const show = (now: number, extra = {}) => render(<I18nProvider><DeadlinePath item={{ ...item, ...extra }} now={now} /></I18nProvider>).container;
const attr = (root: Element, selector: string, name: string) => Number.parseFloat(root.querySelector(selector)!.getAttribute(name)!);
afterEach(cleanup);

describe('deadline ruler', () => {
  it('before the deadline: the filled part is the time that has passed, the mark stands at the end', () => {
    const root = show(created + 1.75 * DAY);
    expect(attr(root, '.ruler-passed', 'width')).toBeCloseTo(25, 1);
    expect(attr(root, '.ruler-limit', 'x1')).toBe(100);
    expect(root.querySelector('.ruler-over')).toBeNull();
    expect(root.querySelectorAll('.ruler-tick')).toHaveLength(6);
    expect(screen.getByText('осталось дней: 6')).toBeTruthy();
  });

  it('after the deadline: the scale continues, so the deadline mark moves left of the overdue part', () => {
    const root = show(created + 10 * DAY, { overdue: true });
    expect(attr(root, '.ruler-limit', 'x1')).toBeCloseTo(70, 1);
    expect(attr(root, '.ruler-over', 'x')).toBeCloseTo(70, 1);
    expect(attr(root, '.ruler-over', 'width')).toBeCloseTo(30, 1);
    expect(screen.getByText('срок прошёл')).toBeTruthy();
  });

  it('trusts the server about being overdue when the clocks disagree', () => {
    const ahead = show(created + 8 * DAY);
    expect(ahead.querySelector('.ruler-over')).toBeNull();
    expect(screen.queryByText('срок прошёл')).toBeNull();
    cleanup();
    show(created + 6.9 * DAY, { overdue: true });
    expect(screen.getByText('срок прошёл')).toBeTruthy();
    cleanup();
    show(created - 3 * DAY);
    expect(screen.getByText('осталось дней: 7')).toBeTruthy();
  });

  it('gives the remaining time to screen readers and hides only the drawing and the start date', () => {
    show(created + DAY);
    expect(screen.getByText('осталось дней: 6').closest('[aria-hidden]')).toBeNull();
    expect(screen.getByText(/^Подано/).getAttribute('aria-hidden')).toBe('true');
  });

  it('is not shown for finished complaints and unreadable dates', () => {
    expect(show(created + DAY, { status: 'closed' }).querySelector('svg')).toBeNull();
    expect(show(created + DAY, { dueAt: 'нет' }).querySelector('svg')).toBeNull();
  });

  it('names inactivity as the reason only when the overdue ladder has not reached its second step', () => {
    expect(escalatedByInactivity({ escalationLevel: 2, overdueHours: 26 })).toBe(true);
    expect(escalatedByInactivity({ escalationLevel: 2, overdueHours: 48 })).toBe(false);
    expect(escalatedByInactivity({ escalationLevel: 1, overdueHours: 26 })).toBe(false);
  });

  it('overdue hours sit on the escalation scale and never leave it', () => {
    const half = render(<OverdueRuler hours={60} />).container;
    expect(attr(half, '.ruler-over', 'width')).toBeCloseTo(50, 1);
    const far = render(<OverdueRuler hours={900} />).container;
    expect(attr(far, '.ruler-over', 'width')).toBe(100);
  });
});
