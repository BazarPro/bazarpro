import { describe, expect, it } from 'vitest';
import { alertAfterLogin, wantsAlert } from './bazaarAlertPath';
import { safeRedirectPath } from './loginRedirect';

describe('mails about new bazaars for visitors (#487)', () => {
  it('leads over the login to the same search with the form open', () => {
    const login = alertAfterLogin(new URLSearchParams('q=Bad Waldsee&km=50'));
    const [path, query] = login.split('?');
    expect(path).toBe('/login');
    const returnTo = safeRedirectPath(new URLSearchParams(query).get('redirect'));
    expect(returnTo).toBe('/browse-events?q=Bad+Waldsee&km=50&alert=new');
    expect(wantsAlert(returnTo)).toBe(true);
  });

  it('leaves everybody else alone', () => {
    expect(wantsAlert(null)).toBe(false);
    expect(wantsAlert('/browse-events?q=Ulm')).toBe(false);
  });
});
