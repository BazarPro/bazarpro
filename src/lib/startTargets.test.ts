import { describe, expect, it } from 'vitest';
import { isStartPath, startTarget } from './startTargets';

describe('startTarget', () => {
  it('opens the overview for members and keeps guests inside the app', () => {
    expect(isStartPath('/start/app')).toBe(true);
    for (const registrationOpen of [true, false]) {
      expect(startTarget('app', { isAuthenticated: true, registrationOpen })).toBe('/');
      expect(startTarget('app', { isAuthenticated: false, registrationOpen })).toBe('/login');
    }
  });

  it('sends signed-in users to their own area', () => {
    const signedIn = { isAuthenticated: true, registrationOpen: false };
    expect(startTarget('organizer', signedIn)).toBe('/my-events');
    expect(startTarget('seller', signedIn)).toBe('/my-products');
  });

  it('sends visitors to the registration and the wizard while registration is open', () => {
    const visitor = { isAuthenticated: false, registrationOpen: true };
    expect(startTarget('organizer', visitor)).toBe('/events/new');
    expect(startTarget('seller', visitor)).toBe('/register?role=participant');
  });

  it('sends visitors to the login while registration is switched off (#334)', () => {
    const visitor = { isAuthenticated: false, registrationOpen: false };
    expect(startTarget('organizer', visitor)).toBe('/login?redirect=%2Fevents%2Fnew');
    expect(startTarget('seller', visitor)).toBe('/login?redirect=%2Fmy-products');
  });
});

describe('isStartPath', () => {
  it('knows the start routes, with or without a trailing slash', () => {
    expect(isStartPath('/start/organizer')).toBe(true);
    expect(isStartPath('/start/seller/')).toBe(true);
    expect(isStartPath('/start')).toBe(false);
    expect(isStartPath('/events/new')).toBe(false);
  });
});
