import { renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useRedirectAfterLogin } from './useRedirectAfterLogin';

const state = vi.hoisted(() => ({
  isAuthenticated: true,
  access: undefined as { organizes?: boolean } | undefined,
  failed: false,
  setRoleOnly: vi.fn(),
}));
vi.mock('../lib/api/react', () => ({
  useAuthState: () => ({ isAuthenticated: state.isAuthenticated }),
  useQueryResult: (_: unknown, args: unknown) =>
    args === 'skip'
      ? { value: undefined, failed: false }
      : { value: state.access, failed: state.failed },
}));
vi.mock('../context/UserRoleContext', () => ({
  useUserRole: () => ({ setRoleOnly: state.setRoleOnly }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn() } }));

const logIn = () => renderHook(() => useRedirectAfterLogin()).result.current;

beforeEach(() => {
  state.isAuthenticated = true;
  state.access = undefined;
  state.failed = false;
  state.setRoleOnly.mockReset();
});

it('waits until it is clear where to start', () => {
  expect(logIn()).toBe(false);
  expect(state.setRoleOnly).not.toHaveBeenCalled();
  state.isAuthenticated = false;
  expect(logIn()).toBe(false);
});

it('starts with organizing where there is a bazaar to work on', () => {
  state.access = { organizes: true };
  expect(logIn()).toBe(true);
  expect(state.setRoleOnly).toHaveBeenLastCalledWith('organizer');
});

it.each([{ organizes: false }, {}])('starts with selling for everybody else', (access) => {
  state.access = access;
  expect(logIn()).toBe(true);
  expect(state.setRoleOnly).toHaveBeenLastCalledWith('participant');
});

it('does not keep anybody out when that cannot be loaded', () => {
  state.failed = true;
  expect(logIn()).toBe(true);
  expect(state.setRoleOnly).toHaveBeenLastCalledWith('participant');
});
