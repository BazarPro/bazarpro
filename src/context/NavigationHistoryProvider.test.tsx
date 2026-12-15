import { render } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { useEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { popToPrevious, readHistory } from '../lib/navigation-history';
import { NavigationHistoryProvider } from './NavigationHistoryProvider';

vi.mock('../lib/api/react', () => ({ useAuthState: () => ({ isAuthenticated: false }) }));
vi.mock('./UserRoleContext', () => ({ useUserRole: () => ({ role: null }) }));

/** Moves on once mounted: a click on a start button, or StartRedirect replacing itself */
function MoveOn({ to, replace = false }: { to: string; replace?: boolean }) {
  const navigate = useNavigate();
  useEffect(() => {
    void navigate(to, { replace });
  }, [navigate, to, replace]);
  return null;
}

describe('NavigationHistoryProvider', () => {
  beforeEach(() => sessionStorage.clear());

  it('keeps the start routes out, so "back" from the login leads to the page before', () => {
    render(
      <MemoryRouter initialEntries={['/features']}>
        <NavigationHistoryProvider>
          <Routes>
            <Route path="/features" element={<MoveOn to="/start/organizer" />} />
            <Route path="/start/organizer" element={<MoveOn to="/login?redirect=x" replace />} />
            <Route path="*" element={null} />
          </Routes>
        </NavigationHistoryProvider>
      </MemoryRouter>
    );
    expect(readHistory('navHistory.global')).toEqual(['/features', '/login?redirect=x']);
    expect(popToPrevious('/login?redirect=x')).toBe('/features');
  });
});
