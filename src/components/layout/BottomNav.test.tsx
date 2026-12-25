import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserRole } from '../../context/UserRoleContext';
import { useEventAccess } from '../../hooks/useEventAccess';
import type { FunctionReference, Id } from '../../lib/api/types';
import { getFunctionName } from '../../lib/api/functions';
import { useQuery } from '../../lib/api/react';
import '../../i18n';
import { BottomNav } from './BottomNav';

vi.mock('../../lib/api/react', () => {
  const useQuery = vi.fn();
  // The dot in the menu reads the same results, only without throwing
  return { useQuery, useOptionalQuery: (...args: unknown[]) => useQuery(...args) };
});
vi.mock('../../hooks/useInstanceConfig', () => ({
  useInstanceConfig: () => ({ isSingle: false }),
}));
vi.mock('../../context/UserRoleContext', () => ({
  useUserRole: () => ({ changeRole: vi.fn() }),
}));
vi.mock('../../context/SidebarContext', () => ({
  useSidebar: () => ({ setMobileSidebarOpen: vi.fn() }),
}));
vi.mock('../../hooks/useEventAccess', () => ({ useEventAccess: vi.fn() }));
vi.mock('../scanner/LazyTeamScanner', () => ({ TeamScanner: () => null }));

const EVENT = 'event1' as Id<'events'>;

function queries(results: Record<string, unknown>) {
  vi.mocked(useQuery).mockImplementation(((fn: unknown, args?: unknown) =>
    args === 'skip'
      ? undefined
      : results[getFunctionName(fn as FunctionReference<'query'>)]) as typeof useQuery);
}

function tabLabels(role: UserRole, eventId?: Id<'events'>) {
  render(
    <MemoryRouter>
      <BottomNav role={role} isAdmin={role === 'administrator'} currentPage="/" eventId={eventId} />
    </MemoryRouter>
  );
  return within(screen.getByRole('navigation'))
    .getAllByRole('button')
    .map((tab) => tab.textContent);
}

function access(canManage: boolean) {
  vi.mocked(useEventAccess).mockReturnValue({ canManage } as ReturnType<typeof useEventAccess>);
}

describe('tab bar', () => {
  beforeEach(() => queries({}));

  it('has the overview first and the scanner in the middle for whoever runs the bazaar', () => {
    access(true);
    expect(tabLabels('organizer', EVENT)).toEqual([
      'Übersicht',
      'Artikel',
      'Scannen',
      'Kasse',
      'Menü',
    ]);
  });

  it('has no scanner without the right to run the bazaar', () => {
    access(false);
    expect(tabLabels('organizer', EVENT)).toEqual(['Übersicht', 'Artikel', 'Kasse', 'Menü']);
  });

  it('swaps the cash desk for the settlement once the bazaar is over', () => {
    access(true);
    queries({ 'events.getEvent': { _id: EVENT, startDate: 0, endDate: Date.now() - 1000 } });
    expect(tabLabels('organizer', EVENT)).toEqual([
      'Übersicht',
      'Artikel',
      'Scannen',
      'Abrechnung',
      'Menü',
    ]);
  });

  it('marks the step due now, on the menu when it sits there (#332)', () => {
    access(true);
    const soon = Date.now() + 10 * 24 * 3600 * 1000;
    queries({
      'eventRoles.getMyRolesForEvent': ['organizer'],
      'eventRoles.getMyPermissionsForEvent': ['intake', 'sale', 'return', 'payout'],
      'events.getEvent': { _id: EVENT, startDate: soon, endDate: soon + 1000 },
      // No promotion yet: "Werbung" is due, and it waits behind the menu
      'insights.getOverview': {
        promoted: false,
        sellers: 0,
        toSettle: 0,
        settled: 0,
        items: {
          total: 0,
          announced: 0,
          available: 0,
          released: 0,
          sold: 0,
          returned: 0,
          donated: 0,
        },
      },
    });
    render(
      <MemoryRouter>
        <BottomNav role="organizer" isAdmin={false} currentPage="/" eventId={EVENT} />
      </MemoryRouter>
    );
    // The name says it too, the dot alone would be silent behind it
    const menu = screen.getByRole('button', { name: 'Menü öffnen – Jetzt dran: Werbung' });
    expect(within(menu).getByRole('img', { name: 'Jetzt dran' })).toBeTruthy();
  });

  it('has the overview first for sellers too', () => {
    expect(tabLabels('participant')).toEqual([
      'Übersicht',
      'Artikel',
      'Verkäufe',
      'Finden',
      'Menü',
    ]);
  });
});
