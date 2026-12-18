import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppMarketingProvider } from '../../../components/marketing/AppMarketingProvider';
import { START_PATHS } from '../../../lib/startTargets';
import { StartRedirect } from './StartRedirect';

const state = vi.hoisted(() => ({
  flags: {} as Record<string, boolean> | undefined,
  failed: false,
  auth: { isLoading: false, isAuthenticated: false },
}));
vi.mock('../../../lib/api/react', () => ({
  useAuthState: () => state.auth,
  useQueryResult: () => ({
    value: state.failed ? undefined : state.flags,
    loading: !state.failed && state.flags === undefined,
    failed: state.failed,
  }),
}));

function Target() {
  const location = useLocation();
  return <p data-testid="target">{location.pathname + location.search}</p>;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppMarketingProvider>
        <Routes>
          <Route path={START_PATHS.app} element={<StartRedirect role="app" />} />
          <Route path={START_PATHS.organizer} element={<StartRedirect role="organizer" />} />
          <Route path={START_PATHS.seller} element={<StartRedirect role="seller" />} />
          <Route path="*" element={<Target />} />
        </Routes>
      </AppMarketingProvider>
    </MemoryRouter>
  );
}

describe('StartRedirect', () => {
  beforeEach(() => {
    state.flags = {};
    state.failed = false;
    state.auth = { isLoading: false, isAuthenticated: false };
  });

  it.each([
    [true, '/'],
    [false, '/login'],
  ] as const)('opens the app without waiting for flags (signed in: %s)', (signedIn, target) => {
    state.flags = undefined;
    state.auth.isAuthenticated = signedIn;
    renderAt(START_PATHS.app);
    expect(screen.getByTestId('target').textContent).toBe(target);
  });

  it('opens the wizard and the registration for visitors', () => {
    renderAt(START_PATHS.organizer);
    expect(screen.getByTestId('target')).toHaveTextContent('/events/new');
    renderAt(START_PATHS.seller);
    expect(screen.getAllByTestId('target')[1]).toHaveTextContent('/register?role=participant');
  });

  it('opens their own area for signed-in users', () => {
    state.auth = { isLoading: false, isAuthenticated: true };
    renderAt(START_PATHS.organizer);
    expect(screen.getByTestId('target')).toHaveTextContent('/my-events');
  });

  it('sends visitors to the login while registration is switched off (#334)', () => {
    state.flags = { is_registration_enabled: false };
    renderAt(START_PATHS.seller);
    expect(screen.getByTestId('target')).toHaveTextContent('/login?redirect=%2Fmy-products');
  });

  it('waits for the session and, for visitors, the flags', () => {
    state.auth = { isLoading: true, isAuthenticated: false };
    renderAt(START_PATHS.organizer);
    expect(screen.queryByTestId('target')).not.toBeInTheDocument();

    state.auth = { isLoading: false, isAuthenticated: false };
    state.flags = undefined;
    renderAt(START_PATHS.organizer);
    expect(screen.queryByTestId('target')).not.toBeInTheDocument();
  });

  it('still leads visitors on when the flags fail for good, never to an error page', () => {
    state.flags = undefined;
    state.failed = true;
    renderAt(START_PATHS.organizer);
    expect(screen.getByTestId('target')).toHaveTextContent('/events/new');
  });
});
