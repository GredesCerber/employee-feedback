import { screen, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';

export const LANGUAGE_GROUP = 'Language / Язык / Тіл';
const names = { en: 'English', ru: 'Русский', kk: 'Қазақша' } as const;

/** Clicks a language in the header / sign-in switcher (EN | RU | KK). */
export async function chooseLanguage(user: UserEvent, locale: keyof typeof names) {
  await user.click(within(screen.getByRole('group', { name: LANGUAGE_GROUP })).getByRole('button', { name: names[locale] }));
}

/** The language whose button is pressed. */
export function currentLanguage(): string | undefined {
  return within(screen.getByRole('group', { name: LANGUAGE_GROUP })).getAllByRole('button')
    .find(button => button.getAttribute('aria-pressed') === 'true')?.getAttribute('lang') ?? undefined;
}
