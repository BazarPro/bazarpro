import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { Doc, EventOverview } from '../../../../../lib/api/types';
import type { HelperPermission } from '../../../../../shared/constants';
import type { VolunteerTask } from '../../../../../shared/volunteers';
import { OverviewBand } from './OverviewBand';

vi.mock('../../../../../lib/api/react', () => ({ useMutation: () => vi.fn() }));
vi.mock('../../../../../components/scanner/LazyTeamScanner', () => ({ TeamScanner: () => null }));
vi.mock('../../../../../components/broadcasts/BroadcastDialog', () => ({
  BroadcastDialog: () => null,
}));

// 13 March 2027, 10 o'clock in Berlin
const NOW = Date.UTC(2027, 2, 13, 9);
const HOUR = 3_600_000;
const event = {
  _id: 'e1',
  title: 'Kinderbasar',
  startDate: NOW - HOUR,
  endDate: NOW + 4 * HOUR,
} as Doc<'events'>;
const overview = {
  items: { total: 9, announced: 0, available: 5, released: 0, sold: 4, returned: 0, donated: 0 },
  itemsSold: 4,
  missingHelpers: [],
  applications: 0,
  toSettle: 0,
  settled: 0,
} as unknown as EventOverview;
const task = (rest: Partial<VolunteerTask>) =>
  ({
    title: 'Kasse',
    starts: NOW - HOUR,
    ends: NOW + HOUR,
    instructions: '',
    permissions: ['sale'],
    ...rest,
  }) as VolunteerTask;

function show(shift: { task: VolunteerTask; running: boolean } | undefined, rights = ['sale']) {
  render(
    <MemoryRouter>
      <OverviewBand
        event={event}
        now={NOW}
        phase="sale"
        overview={overview}
        step={undefined}
        shift={shift}
        canLead={false}
        can={(right: HelperPermission) => rights.includes(right)}
      />
    </MemoryRouter>
  );
}
const heading = () => screen.getByRole('heading').textContent;

describe('the band for helpers', () => {
  it('says what their shift is and until when, with the button for it', () => {
    show({ task: task({ instructions: 'Treffpunkt Eingang.' }), running: true });
    expect(heading()).toBe('Kasse bis 11:00 Uhr');
    expect(screen.getByText(/gerade deine Schicht. Treffpunkt Eingang./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Kasse öffnen' })).toHaveAttribute(
      'href',
      '/events/view/e1/checkout'
    );
  });

  it('opens what the shift is about, not what else they may do', () => {
    const intake = task({ title: 'Annahme', permissions: ['intake'] });
    show({ task: intake, running: true }, ['sale', 'intake']);
    expect(screen.getByRole('link', { name: 'Annahme öffnen' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Kasse öffnen' })).not.toBeInTheDocument();
  });

  it('promises no page they may not open', () => {
    show({ task: task({}), running: true }, []);
    expect(heading()).toBe('Kasse bis 11:00 Uhr');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('names the next shift with its time', () => {
    const later = task({ title: 'Abbau', starts: NOW + 4 * HOUR, ends: NOW + 5 * HOUR });
    show({ task: later, running: false });
    expect(heading()).toBe('Deine nächste Schicht: Abbau');
    expect(screen.getByText(/14:00.*15:00/)).toBeInTheDocument();
  });

  it('stays as it was without a shift', () => {
    show(undefined);
    expect(heading()).toBe('4 Artikel verkauft');
  });
});
