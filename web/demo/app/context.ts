import { createContext, useContext } from 'react';
import type { Role } from '../../src/app/session';
import type { DemoAccount } from '../server/server';

/** Вход без пароля есть только в демо: выбор роли возвращает готовую «сессию» вымышленного сотрудника. */
export const DemoContext = createContext<{ account: (role: Role) => Promise<DemoAccount | null> } | null>(null);
export function useDemo() {
  const demo = useContext(DemoContext);
  if (!demo) throw new Error('DemoContext is required');
  return demo;
}
