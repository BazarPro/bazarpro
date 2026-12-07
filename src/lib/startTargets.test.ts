import { describe, expect, it } from 'vitest';
import { startTarget } from './startTargets';

describe('startTarget', () => {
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
