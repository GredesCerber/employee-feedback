import { readFileSync } from 'node:fs';
import type { Category, Complaint, ReferenceData, User } from './model.js';

/** Departments and categories of a new installation; an administrator assigns people to the categories. */
export const defaults = JSON.parse(readFileSync(new URL('../data/defaults.json', import.meta.url), 'utf8')) as
  Pick<ReferenceData, 'departments' | 'categories'>;

/** Data to start from instead of an empty directory. Tests pass it explicitly; a server never does. */
export interface InitialData { users: User[]; categories: Category[]; complaints: Complaint[] }
