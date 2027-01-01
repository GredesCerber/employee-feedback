import { fireEvent, screen, within } from '@testing-library/react';

/** Открывает шаг формы подачи кнопкой в ряду шагов: 1 — описание, 2 — категория, 3 — проверка и отправка. */
export function openStep(step: 1 | 2 | 3) {
  const steps = screen.getByRole('list', { name: /Шаги формы|Form steps|Форма қадамдары/ });
  fireEvent.click(within(steps).getAllByRole('button')[step - 1]!);
}
