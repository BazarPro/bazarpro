import { startsWithLogin } from './startsWithLogin';
import { splitLocalePrefix } from '../shared/localizedRoutes';

/** Pages of no role: they belong to the global history only (NavigationHistoryProvider). */
const ROLELESS = [
  '/login',
  '/register',
  '/password-reset-request',
  '/bazaars',
  '/contact',
  '/privacy',
  '/terms',
  '/imprint',
  '/public-events',
  '/products/view',
];

/** More pages that open without an account */
const VISITOR = [
  '/events/new',
  '/invite/',
  '/pickup/',
  '/reservation',
  '/slot/',
  '/volunteer/',
  '/benachrichtigungen/',
];

const pathOf = (fullPath: string) => splitLocalePrefix(fullPath.split(/[?#]/)[0]).path;

export function isRolelessPath(fullPath: string): boolean {
  const path = pathOf(fullPath);
  return ROLELESS.some((start) => path.startsWith(start));
}

/** Whether a page opens without an account; others lead a visitor to the login. */
export function isVisitorPath(fullPath: string): boolean {
  const path = pathOf(fullPath);
  return path === '/' || isRolelessPath(path) || VISITOR.some((start) => path.startsWith(start));
}

/** Like isVisitorPath; `/` does not count where it only leads to the login. */
export function opensForVisitors(fullPath: string): boolean {
  return isVisitorPath(fullPath) && !(pathOf(fullPath) === '/' && startsWithLogin());
}
