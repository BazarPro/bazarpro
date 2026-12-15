import { act, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LANGUAGE_STORAGE_KEY } from '../../../i18n';
import { ToMarketingSite } from './ToMarketingSite';

const state = vi.hoisted(() => ({ isLoading: false, disconnected: false, installed: false }));
vi.mock('../../../lib/api/react', () => ({
  useAuthState: () => ({ isLoading: state.isLoading, isAuthenticated: false }),
}));
vi.mock('../../../lib/offlineMode', () => ({
  useDisconnected: () => state.disconnected,
  isOfflineAvailable: () => state.installed,
}));

const replace = vi.fn();
let navigate: ReturnType<typeof useNavigate>;

function Navigator() {
  navigate = useNavigate();
  return null;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Navigator />
      <Routes>
        <Route path="/login" element={<p>Anmeldung</p>} />
        <Route path="*" element={<ToMarketingSite />} />
      </Routes>
    </MemoryRouter>
  );
}

describe('ToMarketingSite', () => {
  beforeEach(() => {
    localStorage.clear();
    Object.assign(state, { isLoading: false, disconnected: false, installed: false });
    window.__BAZARPRO_CONFIG__ = { marketingUrl: 'https://bazarpro.test' };
    vi.stubGlobal('location', { ...window.location, replace });
  });
  afterEach(() => {
    delete window.__BAZARPRO_CONFIG__;
    vi.unstubAllGlobals();
    replace.mockReset();
  });

  it('leads visitors to the landing page, in the language of the address or their own', () => {
    renderAt('/').unmount();
    expect(replace).toHaveBeenLastCalledWith('https://bazarpro.test/');
    renderAt('/en').unmount();
    expect(replace).toHaveBeenLastCalledWith('https://bazarpro.test/en');
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
    renderAt('/');
    expect(replace).toHaveBeenLastCalledWith('https://bazarpro.test/en');
  });

  it('waits until it is known that nobody is signed in', () => {
    state.isLoading = true;
    renderAt('/');
    expect(replace).not.toHaveBeenCalled();
  });

  it('shows the login in the installed app and without connection', () => {
    state.installed = true;
    renderAt('/').unmount();
    state.installed = false;
    state.disconnected = true;
    renderAt('/');
    expect(screen.getByText('Anmeldung')).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it('does not stay empty when `/` is opened again while it leads to the login', () => {
    state.installed = true;
    renderAt('/');
    act(() => void navigate('/', { replace: true }));
    expect(screen.getByText('Anmeldung')).toBeInTheDocument();
  });
});
