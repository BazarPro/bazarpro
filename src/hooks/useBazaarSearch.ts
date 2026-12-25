import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import type { Doc } from '../lib/api/types';
import {
  CONDITIONS,
  WHEN,
  eventPosition,
  loadPlaces,
  locate,
  matchesName,
  searchBazaars,
  type Condition,
  type Origin,
  type Places,
  type When,
} from '../lib/bazaarSearch';

type Category = Doc<'categories'>;

const DEFAULT_RADIUS = 25;

/** Which part of the map shows, in its own units (PostalRegionMap) */
interface MapView {
  x: number;
  y: number;
  upp: number;
}

/**
 * The state of a bazaar search, kept in the address (`?q=89073&km=25&only=directSale`), so
 * a search can be shared and survives the way back from a bazaar.
 */
export function useBazaarSearch<E extends Doc<'events'>>(
  events: readonly E[] | undefined,
  categories: readonly Category[] | undefined
) {
  const [params, setParams] = useSearchParams();
  const { t } = useTranslation('events');
  const [places, setPlaces] = useState<Places>();

  const query = params.get('q') ?? '';
  // The own location, rounded to about a km: `?at=48.40,9.99`
  const at = params.get('at')?.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  const here: Origin | undefined = at
    ? { position: [Number(at[1]), Number(at[2])], label: t('finder.here') }
    : undefined;
  const km = params.get('km');
  const radius = km === 'any' ? undefined : Number(km) || DEFAULT_RADIUS;
  const when = (WHEN as readonly string[]).includes(params.get('when') ?? '')
    ? (params.get('when') as When)
    : 'upcoming';
  const conditions = (params.get('only') ?? '')
    .split(',')
    .filter((value): value is Condition => (CONDITIONS as readonly string[]).includes(value));
  const chosenCategories = (params.get('cat') ?? '').split(',').filter(Boolean);

  const display = params.get('view') === 'map' ? 'map' : 'list';
  // `?pos=62912,-388120,240`: the way back from a bazaar shows the same part of the map
  const [x, y, upp] = (params.get('pos') ?? '').split(',').map(Number);
  const mapView: MapView | undefined =
    Number.isFinite(x) && Number.isFinite(y) && upp > 0 && Number.isFinite(upp)
      ? { x, y, upp }
      : undefined;

  const [placesFailed, setPlacesFailed] = useState(false);
  useEffect(() => {
    if (placesFailed) return;
    let live = true;
    loadPlaces().then(
      (loaded) => live && setPlaces(loaded),
      () => live && setPlacesFailed(true)
    );
    return () => {
      live = false;
    };
  }, [placesFailed]);

  const origin = useMemo(
    () => here ?? (places && query ? locate(places, query) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `here` follows the address
    [places, query, params.get('at'), here?.label]
  );
  // No place: the name of a bazaar or its hall, "Lindenhalle"
  const named = useMemo(() => {
    if (!places || !query || origin) return undefined;
    const found = events?.filter((event) => matchesName(event, query));
    return found?.length ? found : undefined;
  }, [places, query, origin, events]);
  const unknown = !!places && !!query && !origin && !!events && !named;

  const update = (changes: Record<string, string | undefined>, keepScroll = false) =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true, state: keepScroll ? { keepScroll } : null }
    );

  const now = useNow();
  const [results, unplaced] = useMemo(
    () => {
      if (!events) return [undefined, 0];
      const options = {
        places,
        origin,
        radius,
        filters: { when, conditions, categories: chosenCategories },
        categories,
        now,
      };
      // An unknown place filters nothing: all bazaars by date, the field says why
      const found = searchBazaars(named ?? events, options);
      if (!origin || !places) return [found, 0];
      // Without a known address they could be around the corner: said below the results
      const anywhere = searchBazaars(events, { ...options, origin: undefined });
      return [found, anywhere.filter(({ event }) => !eventPosition(places, event)).length];
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the arrays follow the address
    [events, named, places, origin?.label, radius, when, params, categories, now]
  );

  return {
    query,
    origin,
    unknown,
    places,
    radius,
    when,
    conditions,
    chosenCategories,
    results,
    /** The text is the name of these bazaars, not a place */
    named: !!named,
    /** Bazaars left out around a place, as nobody knows where they are */
    unplaced,
    filtered: conditions.length > 0 || chosenCategories.length > 0 || when !== 'upcoming',
    search: (text: string) =>
      // Another place: the map goes there, not to where it was before
      update({ q: text.trim() || undefined, at: undefined, pos: undefined }),
    useHere: ([latitude, longitude]: [number, number]) =>
      update({
        q: undefined,
        at: `${latitude.toFixed(2)},${longitude.toFixed(2)}`,
        pos: undefined,
      }),
    setRadius: (value: number | undefined) =>
      update({
        pos: undefined,
        km: value === undefined ? 'any' : value === DEFAULT_RADIUS ? undefined : String(value),
      }),
    setWhen: (value: When) => update({ when: value === 'upcoming' ? undefined : value }),
    toggleCondition: (condition: Condition) =>
      update({
        only: (conditions.includes(condition)
          ? conditions.filter((other) => other !== condition)
          : [...conditions, condition]
        ).join(','),
      }),
    toggleCategory: (id: string) =>
      update({
        cat: (chosenCategories.includes(id)
          ? chosenCategories.filter((other) => other !== id)
          : [...chosenCategories, id]
        ).join(','),
      }),
    reset: () => update({ only: undefined, cat: undefined, when: undefined }),
    /** The results as a list or on the map */
    display,
    setDisplay: (value: 'list' | 'map') =>
      update({ view: value === 'map' ? value : undefined }, true),
    mapView,
    setMapView: ({ x, y, upp }: MapView) =>
      update({ pos: [x.toFixed(), y.toFixed(), upp.toFixed(1)].join() }, true),
    placesFailed,
    retryPlaces: () => setPlacesFailed(false),
  };
}

export type BazaarSearchState<E extends Doc<'events'>> = ReturnType<typeof useBazaarSearch<E>>;

/** The time, refreshed every minute and when the page is shown again: a tablet left open
 * at the bazaar must not list ended bazaars as upcoming. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = window.setInterval(tick, 60_000);
    const onVisible = () => document.visibilityState === 'visible' && tick();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  return now;
}
