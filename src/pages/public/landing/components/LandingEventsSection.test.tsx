import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import {
  MarketingProvider,
  type MarketingEnv,
} from '../../../../components/marketing/marketingEnv';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Doc, Id } from '../../../../lib/api/types';
import { APP_CARD_PARTS } from '../../../../components/events/appCardParts';
import { LandingEventsSection } from './LandingEventsSection';

vi.mock('../../../../components/ui/image-with-fallback', () => ({
  ImageWithFallback: ({ alt, src }: { alt: string; src?: string }) => (
    <img alt={alt} src={src} data-testid="cover" />
  ),
}));

const DAY = 24 * 60 * 60 * 1000;
const event = (id: string, title: string, offsetDays: number) =>
  ({
    _id: id as Id<'events'>,
    title,
    description: '**Gebrauchte** Kindersachen',
    startDate: Date.now() + offsetDays * DAY,
    endDate: Date.now() + offsetDays * DAY + 5 * 60 * 60 * 1000,
    location: 'Gemeindehaus',
    commission: 10,
  }) as Doc<'events'>;

function renderSection(
  events: Doc<'events'>[],
  includePast = false,
  extra: Partial<ComponentProps<typeof LandingEventsSection>> = {}
) {
  const handlers = { onIncludePastChange: vi.fn() };
  render(
    <MemoryRouter>
      <LandingEventsSection
        events={events}
        categories={[]}
        includePast={includePast}
        card={APP_CARD_PARTS}
        {...handlers}
        {...extra}
      />
    </MemoryRouter>
  );
  return handlers;
}

describe('LandingEventsSection', () => {
  beforeEach(() => {
    // jsdom has no ResizeObserver; the section uses it for the scroll buttons
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      }
    );
  });

  it('the whole card links to its event', () => {
    renderSection([event('e1', 'Herbstbasar', 3)]);
    expect(screen.getByRole('link', { name: /Herbstbasar/ })).toHaveAttribute(
      'href',
      '/public-events/e1'
    );
  });

  it('marks past events, with the same card as the bazaar search', () => {
    renderSection([event('e1', 'Frühjahrsbasar', -30), event('e2', 'Herbstbasar', 3)], true);
    expect(screen.getAllByText('Vorbei')).toHaveLength(1);
    expect(screen.getAllByRole('article')).toHaveLength(2);
  });

  it('without events: hint and link to create one, depending on the past filter', () => {
    const { onIncludePastChange } = renderSection([]);
    expect(screen.getByText('Gerade sind keine öffentlichen Basare geplant')).toBeInTheDocument();
    // The app decides on arrival whether that is the wizard or the login
    expect(screen.getByRole('link', { name: 'Basar anlegen' })).toHaveAttribute(
      'href',
      '/start/organizer'
    );
    fireEvent.click(screen.getByRole('checkbox'));
    expect(onIncludePastChange).toHaveBeenCalledWith(true);
  });

  it('with past events included and none found', () => {
    renderSection([], true);
    expect(screen.getByText('Keine Veranstaltungen gefunden')).toBeInTheDocument();
  });

  it('outside the app: bazaar pages and pictures as the card parts give them', () => {
    renderSection(
      [{ ...event('e1', 'Herbstbasar', 3), coverImage: 'f1' as Id<'_storage'> }],
      false,
      {
        card: {
          Picture: ({ event: found, className }) => (
            <img
              alt=""
              src={`https://app.test/api/files/${found.coverImage}`}
              className={className}
              data-testid="cover"
            />
          ),
          Link: ({ event: found, className, children, 'data-card-link': cardLink }) => (
            <a
              href={`https://app.test/public-events/${found._id}`}
              className={className}
              data-card-link={cardLink}
            >
              {children}
            </a>
          ),
        },
      }
    );
    expect(screen.getByRole('link', { name: /Herbstbasar/ })).toHaveAttribute(
      'href',
      'https://app.test/public-events/e1'
    );
    expect(screen.getByTestId('cover')).toHaveAttribute('src', 'https://app.test/api/files/f1');
  });

  it('searches around a place: in the app through the router, a plain form without script', () => {
    const navigate = vi.fn();
    const env: MarketingEnv = {
      isAuthenticated: false,
      registrationOpen: true,
      isDemoMode: false,
      page: (path) => path,
      app: (path) => `https://app.test${path}`,
      Link: ({ to, ...props }) => <a href={to} {...props} />,
      navigate,
    };
    render(
      <MarketingProvider value={env}>
        <LandingEventsSection
          events={[]}
          categories={[]}
          includePast={false}
          onIncludePastChange={vi.fn()}
          card={APP_CARD_PARTS}
        />
      </MarketingProvider>
    );
    const search = screen.getByRole('search');
    expect(search).toHaveAttribute('action', 'https://app.test/bazaars');
    expect(search).toHaveAttribute('method', 'get');
    const place = screen.getByRole('textbox', { name: 'PLZ oder Ort' });
    expect(place).toHaveAttribute('name', 'q');
    fireEvent.change(place, { target: { value: ' 89073 Ulm ' } });
    fireEvent.submit(search);
    expect(navigate).toHaveBeenCalledWith('https://app.test/bazaars?q=89073%20Ulm');
  });
});
