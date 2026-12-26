import { loginPath } from './loginRedirect';

/** In the address of the signed-in search: open the form for the mails about new bazaars */
export const ALERT_PARAM = 'alert';

/** Sign in or register, then on to the form with the search as it was (#487). */
export function alertAfterLogin(search: URLSearchParams): string {
  const params = new URLSearchParams(search);
  params.set(ALERT_PARAM, 'new');
  return loginPath(`/browse-events?${params}`);
}

/** Whether somebody signs in for these mails. */
export function wantsAlert(returnTo: string | null): boolean {
  return new URLSearchParams(returnTo?.split('?')[1]).has(ALERT_PARAM);
}
