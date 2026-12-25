import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { useBazaarSearch } from '../../hooks/useBazaarSearch';
import type { Doc } from '../../lib/api/types';
import { loadPostalMap } from '../../lib/postalMap';
import { BazaarDisplaySwitch, BazaarResultsView } from './BazaarResultsView';

vi.mock('../../lib/postalMap', async (original) => {
  const module = await original<typeof import('../../lib/postalMap')>();
  return { ...module, loadPostalMap: vi.fn(module.loadPostalMap) };
});

// jsdom lays nothing out: the map gets its size from here
const descriptors = {
  clientWidth: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth'),
  clientHeight: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight'),
};
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => 600,
  });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => 400,
  });
});
afterAll(() => {
  for (const [key, descriptor] of Object.entries(descriptors)) {
    if (descriptor) Object.defineProperty(HTMLElement.prototype, key, descriptor);
  }
});

const DAY = 24 * 60 * 60 * 1000;

function event(id: string, title: string, postalCode?: string) {
  const startDate = Date.now() + 10 * DAY;
  return {
    _id: id,
    title,
    description: '',
    location: 'Halle',
    startDate,
    endDate: startDate + 4 * 60 * 60 * 1000,
    categories: [],
    services: [],
    commission: 10,
    ...(postalCode && { postalCode, city: `Ort ${id}`, country: 'DE' }),
  } as unknown as Doc<'events'>;
}

const HAMBURG = event('hh', 'Hafenbasar', '20095');
const ULM = event('ul', 'Münsterbasar', '89073');
const ULM_TOO = event('ul2', 'Donaubasar', '89075');
const NOWHERE = event('no', 'Basar ohne Ort');

function Harness({ events }: { events: Doc<'events'>[] }) {
  const search = useBazaarSearch(events, []);
  const { search: address } = useLocation();
  return (
    <>
      <output data-testid="address">{address}</output>
      <BazaarDisplaySwitch search={search} />
      <BazaarResultsView search={search} from={`/bazaars${address}`}>
        <p>Die Liste</p>
      </BazaarResultsView>
    </>
  );
}

function renderSearch(events: Doc<'events'>[], address = '/bazaars?view=map') {
  return render(
    <MemoryRouter initialEntries={[address]}>
      <Harness events={events} />
    </MemoryRouter>
  );
}

const address = () => new URLSearchParams(screen.getByTestId('address').textContent!);
const map = () => screen.findByRole('group', { name: /^Karte der gefundenen Basare/ });

describe('bazaars found on the map (#446)', () => {
  beforeEach(() => {
    vi.mocked(loadPostalMap).mockClear();
  });

  it('loads the map only when chosen and keeps the filters', async () => {
    renderSearch([ULM], '/bazaars?q=Ulm&km=50&only=lowCommission');
    expect(screen.getByText('Die Liste')).toBeInTheDocument();
    expect(loadPostalMap).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Karte' }));
    expect(await map()).toBeInTheDocument();
    expect(screen.queryByText('Die Liste')).toBeNull();
    expect(Object.fromEntries(address())).toMatchObject({
      q: 'Ulm',
      km: '50',
      only: 'lowCommission',
      view: 'map',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Liste' }));
    expect(screen.getByText('Die Liste')).toBeInTheDocument();
    expect(address().get('q')).toBe('Ulm');
  });

  it('opens a card for one bazaar, with the way to its page and back to the marker', async () => {
    renderSearch([HAMBURG, ULM]);
    await map();
    const marker = screen.getByRole('button', { name: /^Hafenbasar, .*20095 Ort hh$/ });
    fireEvent.click(marker);
    const card = screen.getByRole('region', { name: 'Ausgewählte Basare' });
    expect(card).toHaveFocus();
    expect(within(card).getByText('20095 Ort hh')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Zum Basar: Hafenbasar' })).toHaveAttribute(
      'href',
      '/public-events/hh'
    );
    fireEvent.keyDown(card, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Ausgewählte Basare' })).toBeNull();
    expect(marker).toHaveFocus();
  });

  it('lists the bazaars of one postal code area, which no zoom separates', async () => {
    renderSearch([ULM, ULM_TOO, HAMBURG]);
    await map();
    fireEvent.click(screen.getByRole('button', { name: '2 Basare zeigen' }));
    const card = screen.getByRole('region', { name: 'Ausgewählte Basare' });
    expect(
      within(card)
        .getAllByRole('heading')
        .map((title) => title.textContent)
    ).toEqual(['Münsterbasar', 'Donaubasar']);
  });

  it('notes in the address where the map was moved by keyboard, and starts there again', async () => {
    const { unmount } = renderSearch([HAMBURG, ULM]);
    fireEvent.keyDown(await map(), { key: '+' });
    fireEvent.keyDown(await map(), { key: 'ArrowDown' });
    const moved = address().get('pos');
    expect(moved).toMatch(/^-?\d+,-?\d+,\d+\.\d$/);
    const drawn = () => document.querySelector('svg[viewBox*="-"][role="img"]')!;
    const [, y] = drawn().getAttribute('viewBox')!.split(' ').map(Number);
    unmount();
    renderSearch([HAMBURG, ULM], `/bazaars?view=map&pos=${moved}`);
    await map();
    expect(Number(drawn().getAttribute('viewBox')!.split(' ')[1])).toBeCloseTo(y, -2);
    expect(address().get('pos')).toBe(moved);
  });

  it('says which bazaars are only in the list', async () => {
    renderSearch([ULM, NOWHERE]);
    await map();
    expect(screen.getByText('1 Basar ohne bekannten Ort steht nur in der Liste.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Liste zeigen' }));
    expect(screen.getByText('Die Liste')).toBeInTheDocument();
  });

  it('shows the list when the map does not load, and tries again on request', async () => {
    vi.mocked(loadPostalMap).mockRejectedValueOnce(new Error('offline'));
    renderSearch([ULM]);
    expect(await screen.findByText(/Karte konnte nicht geladen werden/)).toBeInTheDocument();
    expect(screen.getByText('Die Liste')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(await map()).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Die Liste')).toBeNull());
  });
});
