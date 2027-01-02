// Shared by the app and the web server (server/index.ts).
import { APP_LOCALIZED_ROUTES, splitLocalePrefix } from './localizedRoutes.ts';

/**
 * Paths of the <Route>s in src/App.tsx. The web server answers other paths with
 * 404, so search engines drop them instead of indexing the start page under them.
 * appRoutes.test.ts keeps the list in sync with App.tsx. Without the pages in other
 * languages (`/en/contact`, src/shared/localizedRoutes.ts), which isAppRoute adds.
 */
export const APP_ROUTES = [
  '/',
  '/proof',
  '/reservation',
  '/login',
  '/register',
  '/start/organizer',
  '/start/app',
  '/start/seller',
  '/password-reset-request',
  '/contact',
  '/privacy',
  '/terms',
  '/imprint',
  '/invite/:token',
  '/volunteer/:token',
  '/volunteer/confirm',
  '/pickup',
  '/benachrichtigungen/abbestellen',
  '/products/view/:productId',
  '/p/:productId',
  '/public-events/:eventId',
  '/public-events/:eventId/products',
  '/public-events/:eventId/entry',
  '/slot',
  '/bazaars',
  '/browse-events',
  '/my-products',
  '/my-products/take-along',
  '/my-products/leftovers',
  '/my-bazaars',
  '/my-bazaars/:eventId',
  '/my-sales',
  '/my-reservations',
  '/my-reservations/:reservationId',
  '/messages/:messageId',
  '/products/new',
  '/products/edit/:productId',
  '/account',
  '/my-events',
  '/events/new',
  '/events/edit/:eventId',
  '/events/view/:eventId',
  '/events/view/:eventId/sellers',
  '/events/view/:eventId/sellers/:sellerId',
  '/events/view/:eventId/intake',
  '/events/view/:eventId/intake/:sellerId',
  '/events/view/:eventId/settle',
  '/events/view/:eventId/settle/:sellerId',
  '/events/view/:eventId/live',
  '/events/view/:eventId/regulars',
  '/events/view/:eventId/applications',
  '/events/view/:eventId/volunteers',
  '/events/view/:eventId/slots',
  '/events/view/:eventId/reservations',
  '/events/view/:eventId/products',
  '/events/view/:eventId/products/setup',
  '/events/view/:eventId/checkout',
  '/events/view/:eventId/checkout/fullscreen',
  '/events/view/:eventId/checkout/training',
  '/events/view/:eventId/cash',
  '/events/view/:eventId/receipts',
  '/events/view/:eventId/transfers',
  '/events/view/:eventId/promo',
  '/events/view/:eventId/settings',
  '/admin-panel',
  '/admin/users',
  '/admin/events',
  '/admin',
  '/admin/reports',
  '/admin/categories',
  '/admin/content',
  '/admin/messages',
  '/admin/log',
  '/admin/settings',
  '/admin/features',
  '/admin/pages',
];

function toPattern(route: string): RegExp {
  const segments = route
    .split('/')
    .filter(Boolean)
    .map((segment) =>
      segment.startsWith(':') ? '[^/]+' : segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    );
  // Like React Router: case-insensitive, with or without trailing slash
  return new RegExp(`^/${segments.join('/')}${segments.length ? '/?' : ''}$`, 'i');
}

const PATTERNS = APP_ROUTES.map(toPattern);

/** Whether the app renders a page for this path (instead of sending it to the start page). */
export function isAppRoute(pathname: string): boolean {
  if (PATTERNS.some((pattern) => pattern.test(pathname))) return true;
  // The same pages in another language: /en, /en/contact
  const { locale, path } = splitLocalePrefix(pathname);
  return locale !== null && APP_LOCALIZED_ROUTES.includes(path.toLowerCase());
}
