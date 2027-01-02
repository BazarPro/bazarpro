import { List, Map as MapIcon } from 'lucide-react';
import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { BazaarSearchState } from '../../hooks/useBazaarSearch';
import type { Doc } from '../../lib/api/types';
import { cn } from '../../lib/utils';
import { Button } from '../ui/button';
import { CardGridSkeleton, Loading } from '../ui/loading';
import { Notice } from '../ui/notice';
import type { BazaarMapProps } from './BazaarMap';

const DISPLAYS = [
  ['list', List],
  ['map', MapIcon],
] as const;

/** List or map, above the results. */
export function BazaarDisplaySwitch<E extends Doc<'events'>>({
  search,
}: {
  search: BazaarSearchState<E>;
}) {
  const { t } = useTranslation('events');
  return (
    <div
      role="group"
      aria-label={t('finder.display.label')}
      className="inline-flex shrink-0 rounded-full border bg-muted p-0.5"
    >
      {DISPLAYS.map(([display, Icon]) => (
        <button
          key={display}
          type="button"
          aria-pressed={search.display === display}
          title={t(`finder.display.${display}`)}
          onClick={() => search.setDisplay(display)}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring',
            search.display === display
              ? 'bg-card text-foreground shadow-sm ring-1 ring-border dark:bg-primary/25 dark:ring-primary/50'
              : 'text-muted-foreground hover:text-foreground'
          )}
        >
          <Icon className="size-4" aria-hidden />
          <span className="max-sm:sr-only">{t(`finder.display.${display}`)}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * The bazaars found as the list (`children`) or on the map. The map's code and data load
 * once it is chosen; when that fails, the list shows with a note.
 */
export function BazaarResultsView<E extends Doc<'events'>>({
  search,
  from,
  children,
}: {
  search: BazaarSearchState<E>;
  /** Where the way back from a bazaar leads */
  from: string;
  children: ReactNode;
}) {
  const { t } = useTranslation('events');
  const [loaded, setLoaded] = useState<{ Map: ComponentType<BazaarMapProps> }>();
  const [failed, setFailed] = useState(false);
  const wanted = search.display === 'map';

  useEffect(() => {
    if (!wanted || loaded || failed) return;
    let live = true;
    import('./BazaarMap').then(
      ({ BazaarMap }) => live && setLoaded({ Map: BazaarMap }),
      () => live && setFailed(true)
    );
    return () => {
      live = false;
    };
  }, [wanted, loaded, failed]);

  if (!wanted || !search.results) return children;
  if (failed || search.placesFailed) {
    return (
      <div className="space-y-4">
        <Notice
          variant="warning"
          role="status"
          action={
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setFailed(false);
                search.retryPlaces();
              }}
            >
              {t('loadState.retry', { ns: 'common' })}
            </Button>
          }
        >
          {t('finder.onMap.failed')}
        </Notice>
        {children}
      </div>
    );
  }
  if (!loaded || !search.places) {
    return (
      <Loading>
        <CardGridSkeleton count={1} />
      </Loading>
    );
  }
  return (
    <loaded.Map
      results={search.results}
      places={search.places}
      origin={search.origin}
      radius={search.radius}
      from={from}
      start={search.mapView}
      onRest={search.setMapView}
      onShowList={() => search.setDisplay('list')}
      onFail={() => setFailed(true)}
    />
  );
}
