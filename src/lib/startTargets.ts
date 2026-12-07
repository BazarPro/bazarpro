import { loginPath } from './loginRedirect';

/**
 * Ways into the app from the "Basar organisieren" / "Als Verkäufer mitmachen" buttons of
 * the marketing pages. Plain links, so they also work from the static marketing site
 * (apps/site, #68), which does not know whether the visitor is signed in: the app decides
 * on arrival (pages/public/start/StartRedirect.tsx).
 */
export const START_PATHS = {
  organizer: '/start/organizer',
  seller: '/start/seller',
} as const;

export type StartRole = keyof typeof START_PATHS;

/**
 * Where a start button leads. Visitors set up a bazaar first and sign up only to create it;
 * without registration the wizard would end in a locked form, so they log in first (#334).
 */
export function startTarget(
  role: StartRole,
  { isAuthenticated, registrationOpen }: { isAuthenticated: boolean; registrationOpen: boolean }
): string {
  if (role === 'organizer') {
    if (isAuthenticated) return '/my-events';
    return registrationOpen ? '/events/new' : loginPath('/events/new');
  }
  if (isAuthenticated) return '/my-products';
  return registrationOpen ? '/register?role=participant' : loginPath('/my-products');
}
