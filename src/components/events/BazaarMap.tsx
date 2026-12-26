import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, MapPin, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { Doc } from '../../lib/api/types';
import { eventPosition, type Found, type Origin, type Places } from '../../lib/bazaarSearch';
import { groupByDistance } from '../../lib/mapGroups';
import {
  areaAt,
  combineMaps,
  loadPostalMap,
  project,
  unitsPerKm,
  type CombinedMap,
  type Point,
} from '../../lib/postalMap';
import { COUNTRIES, type Country } from '../../shared/constants';
import { dateLocale } from '../../i18n/format';
import { cn, formatDateRangeDE } from '../../lib/utils';
import { Button } from '../ui/button';
import { Notice } from '../ui/notice';
import { CardGridSkeleton, Loading } from '../ui/loading';
import { PostalRegionMap, type MapFocus, type MapOverlay, type View } from './PostalRegionMap';

type SearchEvent = Doc<'events'>;

/** Markers closer than this on the screen become one */
const MARKER_GAP_PX = 52;
/** Without a place searched for the map shows at least this much around the bazaars */
const MIN_RADIUS_KM = 40;
/**
 * As close as the map goes (map units per pixel): a postal code area fills about half a
 * phone. Closer up its middle would look like an address
 */
const CLOSEST = 3;
const NO_AREAS: ReadonlySet<string> = new Set();

export interface BazaarMapProps {
  results: readonly Found<SearchEvent>[];
  places: Places;
  origin?: Origin;
  /** km; undefined: any distance */
  radius?: number;
  /** Where the way back from a bazaar leads */
  from: string;
  /** Where the user left the map */
  start?: View;
  onRest: (view: View) => void;
  onShowList: () => void;
  onFail: () => void;
}

/** The maps of the countries that have something to show; Germany when nothing has. */
function useMaps(countries: string, onFail: () => void) {
  const [data, setData] = useState<CombinedMap>();
  const failed = useRef(onFail);
  failed.current = onFail;
  useEffect(() => {
    let live = true;
    Promise.all((countries.split(',') as Country[]).map(loadPostalMap)).then(
      (maps) => live && setData(combineMaps(maps)),
      () => live && failed.current()
    );
    return () => {
      live = false;
    };
  }, [countries]);
  return data;
}

/** The town, as on the card in the list */
const placeOf = (event: SearchEvent) =>
  event.city ? [event.postalCode, event.city].filter(Boolean).join(' ') : event.location;

/**
 * The bazaars found on the app's own map of postal codes: no map service learns who looks
 * where. A bazaar sits in the middle of its postal code area, which is shaded, so it does
 * not look like an address. Loaded only when somebody chooses the map.
 */
export function BazaarMap({
  results,
  places,
  origin,
  radius,
  from,
  start,
  onRest,
  onShowList,
  onFail,
}: BazaarMapProps) {
  const { t } = useTranslation('events');
  const placed = useMemo(
    () =>
      results.flatMap(({ event }) => {
        const position = eventPosition(places, event);
        return position ? [{ item: event, point: project(position[1], position[0]) }] : [];
      }),
    [results, places]
  );
  const unplaced = results.length - placed.length;

  const wanted = new Set([origin?.country, ...placed.map(({ item }) => item.country || 'DE')]);
  const countries = COUNTRIES.filter((country) => wanted.has(country)).join(',') || 'DE';
  const data = useMaps(countries, onFail);

  const center = useMemo(() => origin && project(origin.position[1], origin.position[0]), [origin]);
  const focus = useMemo(
    (): MapFocus =>
      center && radius
        ? { center, km: radius }
        : around([...placed.map(({ point }) => point), ...(center ? [center] : [])]),
    [center, radius, placed]
  );
  const circle = useMemo(
    () => (center && radius ? { center, km: radius } : undefined),
    [center, radius]
  );
  /** The postal code areas with a bazaar */
  const areas = useMemo(
    () =>
      data ? new Set(placed.flatMap(({ point }) => areaAt(data.areas, point)?.p ?? [])) : NO_AREAS,
    [data, placed]
  );

  const [chosen, setChosen] = useState<string[]>([]);
  const selected = placed.map(({ item }) => item).filter(({ _id }) => chosen.includes(_id));
  const card = useRef<HTMLDivElement>(null);
  const marker = useRef<HTMLElement | null>(null);
  const chosenKey = selected.map(({ _id }) => _id).join();
  useEffect(() => {
    if (!chosenKey) return;
    card.current?.focus({ preventScroll: true });
    // On phones the map can reach below the screen
    card.current?.scrollIntoView?.({ block: 'nearest' });
  }, [chosenKey]);
  const close = () => {
    setChosen([]);
    if (marker.current?.isConnected) marker.current.focus({ preventScroll: true });
  };

  if (!data) {
    return (
      <Loading>
        <CardGridSkeleton count={1} />
      </Loading>
    );
  }

  const markers = ({ upp, place, zoomTo }: MapOverlay) => (
    <div className="pointer-events-none absolute inset-0">
      {groupByDistance(placed, MARKER_GAP_PX * upp).map(({ items, points, center }) => {
        const { left, top, shown } = place(center);
        const [event] = items;
        const single = items.length === 1;
        const active = items.some(({ _id }) => chosen.includes(_id));
        return (
          <button
            key={event._id}
            type="button"
            // Beyond the frame: focus must not scroll it into view
            tabIndex={shown ? undefined : -1}
            aria-hidden={!shown || undefined}
            aria-label={
              single
                ? `${event.title}, ${formatDateRangeDE(event.startDate, event.endDate)}, ${placeOf(event)}`
                : t('finder.onMap.group', { count: items.length })
            }
            aria-pressed={active}
            onClick={(click) => {
              marker.current = click.currentTarget;
              if (single || !zoomTo(points, MARKER_GAP_PX)) {
                setChosen(items.map(({ _id }) => _id));
              }
            }}
            style={{ left, top }}
            className={cn(
              'pointer-events-auto absolute flex h-11 min-w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center whitespace-nowrap rounded-full border-2 border-card bg-primary px-2.5 text-sm font-bold tabular-nums text-primary-foreground shadow-md outline-none transition-shadow hover:shadow-lg focus-visible:ring-[3px] focus-visible:ring-ring',
              single && 'h-9 text-xs',
              active && 'ring-[3px] ring-primary/50'
            )}
          >
            {single
              ? new Date(event.startDate).toLocaleDateString(dateLocale(), {
                  day: 'numeric',
                  month: 'short',
                })
              : items.length}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-3">
      <div className="relative">
        <PostalRegionMap
          data={data}
          selected={areas}
          partial={NO_AREAS}
          label={t('finder.onMap.label')}
          here={center}
          circle={circle}
          focus={focus}
          closest={CLOSEST}
          start={start}
          onRest={onRest}
          onTap={() => setChosen([])}
          overlay={markers}
          className="h-[min(70svh,38rem)] min-h-80"
        />
        {selected.length > 0 && (
          <div
            ref={card}
            role="region"
            aria-label={t('finder.onMap.selected')}
            tabIndex={-1}
            onKeyDown={(event) => event.key === 'Escape' && close()}
            className="absolute inset-x-2 bottom-6 max-h-[60%] overflow-y-auto rounded-xl border bg-card shadow-lg outline-none sm:right-auto sm:w-96"
          >
            <button
              type="button"
              onClick={close}
              aria-label={t('close', { ns: 'common' })}
              className="absolute right-1 top-1 z-10 flex size-10 items-center justify-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring"
            >
              <X className="size-4" />
            </button>
            <ul className="divide-y">
              {selected.map((event) => (
                <li key={event._id} className="space-y-1.5 p-4 pr-12">
                  <h3 className="line-clamp-2 font-bold leading-snug">{event.title}</h3>
                  <p className="flex items-start gap-1.5 text-sm">
                    <CalendarDays className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    {formatDateRangeDE(event.startDate, event.endDate)}
                  </p>
                  <p className="flex items-start gap-1.5 text-sm text-muted-foreground">
                    <MapPin className="mt-0.5 size-4 shrink-0" />
                    {placeOf(event)}
                  </p>
                  <Button asChild size="sm" className="mt-1.5">
                    <Link
                      to={`/public-events/${event._id}`}
                      state={{ from }}
                      aria-label={`${t('finder.onMap.open')}: ${event.title}`}
                    >
                      {t('finder.onMap.open')}
                    </Link>
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <p className="text-sm text-muted-foreground">{t('finder.onMap.approximate')}</p>
      {unplaced > 0 && (
        <Notice
          icon={MapPin}
          action={
            <Button variant="outline" size="sm" onClick={onShowList}>
              {t('finder.onMap.toList')}
            </Button>
          }
        >
          {t('finder.onMap.unplaced', { count: unplaced })}
        </Notice>
      )}
    </div>
  );
}

/** The part of the map with all points and some room; the whole map without any. */
function around(points: Point[]): MapFocus {
  if (points.length === 0) return 'country';
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const [minX, maxX] = [Math.min(...xs), Math.max(...xs)];
  const [minY, maxY] = [Math.min(...ys), Math.max(...ys)];
  const center: Point = [(minX + maxX) / 2, (minY + maxY) / 2];
  const km = Math.hypot(maxX - minX, maxY - minY) / 2 / unitsPerKm(center);
  return { center, km: Math.max(Math.round(km), MIN_RADIUS_KM) };
}
