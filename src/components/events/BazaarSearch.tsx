import { Notice } from '../../components/ui/notice';
import {
  Check,
  ChevronDown,
  LoaderCircle,
  LocateFixed,
  MapPin,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Doc } from '../../lib/api/types';
import { CONDITIONS, LOW_COMMISSION, RADII, WHEN, suggestPlaces } from '../../lib/bazaarSearch';
import type { BazaarSearchState } from '../../hooks/useBazaarSearch';
import { categoryName } from '../../i18n/categories';
import { groupCategories } from '../../shared/categoryTree';
import { cn } from '../../lib/utils';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { PageBand } from '../ui/page-band';
import { BazaarCard, type BazaarCardProps } from './BazaarCard';
import { APP_CARD_PARTS } from './appCardParts';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';

type Category = Doc<'categories'>;

/** Conditions shown at once; the others behind "Mehr Filter" */
const PRIMARY_CONDITIONS = 3;

/**
 * The question and the search on the blue band, below it the filters: the top of the bazaar
 * search, alike for visitors (/bazaars, across the page) and signed-in sellers
 * (/browse-events, as a panel).
 */
export function BazaarFinderHero<E extends Doc<'events'>>({
  search,
  categories,
  inApp = false,
  children,
}: {
  search: BazaarSearchState<E>;
  categories: readonly Category[] | undefined;
  /** Inside the app frame: a rounded panel instead of a band across the page */
  inApp?: boolean;
  /** Beside the filters: list or map */
  children?: ReactNode;
}) {
  const { t } = useTranslation('events');
  return (
    <div>
      <PageBand bleed={!inApp} title={t('finder.question')}>
        <BazaarSearchBar search={search} className="mt-5 max-w-3xl" />
      </PageBand>
      <div className={cn('pt-5', !inApp && 'mx-auto max-w-5xl px-4')}>
        <BazaarFilters search={search} categories={categories}>
          {children}
        </BazaarFilters>
      </div>
    </div>
  );
}

/** Postal code or town, the radius and the own location: the top of the search. */
export function BazaarSearchBar<E extends Doc<'events'>>({
  search,
  className,
}: {
  search: BazaarSearchState<E>;
  className?: string;
}) {
  const { t } = useTranslation('events');
  const [text, setText] = useState(search.query);
  const [locating, setLocating] = useState(false);
  const [failed, setFailed] = useState(false);
  const listId = useId();
  const fieldId = useId();
  const suggestions = search.places ? suggestPlaces(search.places, text) : [];

  useEffect(() => setText(search.query), [search.query]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setFailed(false);
    search.search(text);
  };

  const findMe = () => {
    if (!navigator.geolocation) return setFailed(true);
    setLocating(true);
    setFailed(false);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocating(false);
        setText('');
        search.useHere([coords.latitude, coords.longitude]);
      },
      () => {
        setLocating(false);
        setFailed(true);
      },
      { maximumAge: 10 * 60 * 1000, timeout: 15_000 }
    );
  };

  const message = failed
    ? t('finder.locationFailed')
    : search.unknown
      ? t('finder.unknownPlace', { query: search.query })
      : null;

  return (
    <div className={className}>
      <form
        role="search"
        onSubmit={submit}
        className="flex flex-col gap-2 rounded-2xl bg-card p-2 text-foreground shadow-sm sm:flex-row sm:items-center"
      >
        <label htmlFor={fieldId} className="sr-only">
          {t('finder.whereOrName')}
        </label>
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
          <Input
            id={fieldId}
            value={text}
            onChange={(change) => setText(change.target.value)}
            placeholder={t('finder.whereOrNamePlaceholder')}
            list={listId}
            autoComplete="postal-code"
            enterKeyHint="search"
            className="h-12 border-transparent bg-transparent pl-11 pr-12 text-base shadow-none sm:text-lg dark:bg-transparent"
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="absolute right-1 top-1/2 -translate-y-1/2 rounded-full text-primary dark:text-foreground"
            onClick={findMe}
            disabled={locating}
            aria-label={t('finder.myLocation')}
            title={t('finder.myLocation')}
          >
            {locating ? <LoaderCircle className="animate-spin" /> : <LocateFixed />}
          </Button>
          <datalist id={listId}>
            {suggestions.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </div>
        {/* With large text "Suchen" moves to a line of its own */}
        <div className="flex flex-wrap items-center gap-2">
          <RadiusSelect value={search.radius} onChange={search.setRadius} />
          <Button type="submit" size="lg" className="h-11 flex-1 sm:flex-none">
            {t('finder.search')}
          </Button>
        </div>
      </form>
      {/* A note in the warning colour, and no gap while there is none */}
      <div aria-live="polite">
        {message && (
          <Notice variant="warning" icon={MapPin} className="mt-2">
            {message}
          </Notice>
        )}
      </div>
    </div>
  );
}

function RadiusSelect({
  value,
  onChange,
}: {
  value: number | undefined;
  onChange: (value: number | undefined) => void;
}) {
  const { t } = useTranslation('events');
  const id = useId();
  return (
    <div className="relative">
      <label htmlFor={id} className="sr-only">
        {t('finder.radius')}
      </label>
      <select
        id={id}
        value={value ?? 'any'}
        onChange={(change) =>
          onChange(change.target.value === 'any' ? undefined : Number(change.target.value))
        }
        className="h-11 appearance-none rounded-md border bg-background pl-3 pr-8 text-sm font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
      >
        {RADII.map((km) => (
          <option key={km} value={km}>
            {t('finder.km', { km })}
          </option>
        ))}
        <option value="any">{t('finder.anyDistance')}</option>
      </select>
      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
    </div>
  );
}

/** When, the conditions for sellers and the categories, as chips under the search. */
export function BazaarFilters<E extends Doc<'events'>>({
  search,
  categories,
  children,
}: {
  search: BazaarSearchState<E>;
  categories: readonly Category[] | undefined;
  /** At the end of the first line */
  children?: ReactNode;
}) {
  const { t } = useTranslation('events');
  const [showAll, setShowAll] = useState(false);
  const mainCategories = useMemo(
    () => groupCategories(categories ?? []).map(({ category }) => category),
    [categories]
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div
          role="radiogroup"
          aria-label={t('finder.when.label')}
          // Phones: beside list or map; with large text the row scrolls instead of pushing
          // the page sideways
          className="flex min-w-0 overflow-x-auto scroll-edges rounded-full border bg-muted p-0.5 [scrollbar-width:none] max-sm:flex-1"
        >
          {WHEN.map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={search.when === value}
              onClick={() => search.setWhen(value)}
              className={cn(
                'whitespace-nowrap rounded-full px-2.5 py-1.5 text-sm font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring max-sm:flex-1 sm:px-3',
                search.when === value
                  ? 'bg-card text-foreground shadow-sm ring-1 ring-border dark:bg-primary/25 dark:ring-primary/50'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {t(`finder.when.${value}`)}
            </button>
          ))}
        </div>
        {search.filtered && (
          <button
            type="button"
            onClick={search.reset}
            className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-sm font-medium text-primary hover:underline max-sm:order-last"
          >
            <X className="size-3.5" />
            {t('finder.reset')}
          </button>
        )}
        {children && <div className="sm:ml-auto">{children}</div>}
      </div>
      {/* Phones: one row to swipe instead of three that push the results down */}
      <div className="-mx-4 flex gap-2 overflow-x-auto scroll-edges px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
        {mainCategories.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Chip active={search.chosenCategories.length > 0}>
                <SlidersHorizontal className="size-3.5" />
                {search.chosenCategories.length > 0
                  ? t('finder.categoriesCount', { count: search.chosenCategories.length })
                  : t('finder.categories')}
                <ChevronDown className="size-3.5" />
              </Chip>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="max-h-80 min-w-56 overflow-y-auto">
              {mainCategories.map((category) => (
                <DropdownMenuCheckboxItem
                  key={category._id}
                  checked={search.chosenCategories.includes(category._id)}
                  onSelect={(select) => select.preventDefault()}
                  onCheckedChange={() => search.toggleCategory(category._id)}
                >
                  {categoryName(category)}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <div role="group" aria-label={t('finder.conditionsLabel')} className="contents">
          {CONDITIONS.filter(
            (condition, index) =>
              index < PRIMARY_CONDITIONS || showAll || search.conditions.includes(condition)
          ).map((condition) => {
            const active = search.conditions.includes(condition);
            return (
              <Chip
                key={condition}
                active={active}
                aria-pressed={active}
                title={t(`finder.conditionHints.${condition}`, { percent: LOW_COMMISSION })}
                onClick={() => search.toggleCondition(condition)}
              >
                {active && <Check className="size-3.5" />}
                {t(`finder.conditions.${condition}`, { percent: LOW_COMMISSION })}
              </Chip>
            );
          })}
          {!showAll && (
            <button
              type="button"
              onClick={() => setShowAll(true)}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-1.5 text-sm font-medium text-primary hover:underline"
            >
              <Plus className="size-3.5" />
              {t('finder.more')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function Chip({
  active,
  children,
  ...props
}: { active: boolean; children: ReactNode } & React.ComponentProps<'button'>) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-sm font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring',
        active
          ? 'border-primary bg-primary text-primary-foreground'
          : 'bg-card hover:border-primary/50 hover:bg-accent'
      )}
    >
      {children}
    </button>
  );
}

/** "12 Basare im Umkreis von 25 km um 89073" above the results. */
export function BazaarResultsHeading<E extends Doc<'events'>>({
  search,
  id,
}: {
  search: BazaarSearchState<E>;
  id?: string;
}) {
  const { t } = useTranslation('events');
  if (!search.results) return null;
  const count = search.results.length;
  const place = search.origin?.label;
  return (
    <h2 id={id} className="text-lg font-semibold" aria-live="polite">
      {t('finder.results', { count })}{' '}
      <span className="font-normal text-muted-foreground">
        {place
          ? search.radius
            ? t('finder.around', { km: search.radius, place })
            : t('finder.aroundAny', { place })
          : search.unknown
            ? t('finder.allUnknown')
            : search.named
              ? t('finder.withName', { name: search.query })
              : t(`finder.span.${search.when}`)}
      </span>
    </h2>
  );
}

/** Nothing found: what to change, and to organize one where there is none. */
export function BazaarSearchEmpty<E extends Doc<'events'>>({
  search,
  onOrganize,
  alert,
  noneText,
}: {
  search: BazaarSearchState<E>;
  onOrganize?: () => void;
  /** The way to a mail once there is a bazaar */
  alert?: ReactNode;
  /** Without place and filters: why there is nothing */
  noneText?: string;
}) {
  const { t } = useTranslation('events');
  const wider = RADII.find((km) => search.radius !== undefined && km > search.radius);
  return (
    <div className="flex flex-col items-center gap-4 rounded-2xl border-2 border-dashed px-6 py-10 text-center">
      <MapPin className="size-10 text-muted-foreground" />
      <p className="max-w-md text-muted-foreground">
        {search.unknown
          ? t('finder.unknownPlace', { query: search.query })
          : search.filtered
            ? t('finder.noneFiltered')
            : search.origin && search.radius
              ? t('finder.noneAround', { km: search.radius })
              : search.named
                ? t('finder.noneNamed', { name: search.query })
                : (noneText ?? t('finder.noneAtAll'))}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        {search.filtered && (
          <Button variant="outline" onClick={search.reset}>
            {t('finder.reset')}
          </Button>
        )}
        {search.origin && search.radius && (
          <Button variant="outline" onClick={() => search.setRadius(wider)}>
            {wider ? t('finder.widen', { km: wider }) : t('finder.anyDistance')}
          </Button>
        )}
        {search.named && search.when !== 'past' && (
          <Button variant="outline" onClick={() => search.setWhen('past')}>
            {t('finder.showPast')}
          </Button>
        )}
      </div>
      {alert && (
        <div className="space-y-3">
          <p className="max-w-md text-sm text-muted-foreground">{t('alert.emptyText')}</p>
          {alert}
        </div>
      )}
      {onOrganize && (
        <div className="mt-2 border-t pt-5">
          <p className="font-semibold">{t('finder.organizeTitle')}</p>
          <p className="mb-3 text-sm text-muted-foreground">{t('finder.organizeText')}</p>
          <Button variant="outline" onClick={onOrganize}>
            {t('finder.organize')}
          </Button>
        </div>
      )}
    </div>
  );
}

/** Below a search around a place: how many bazaars it cannot tell about. */
export function BazaarsWithoutPlace<E extends Doc<'events'>>({
  search,
}: {
  search: BazaarSearchState<E>;
}) {
  const { t } = useTranslation('events');
  if (search.unplaced === 0) return null;
  return (
    <Notice
      action={
        <Button variant="outline" size="sm" onClick={() => search.search('')}>
          {t('finder.showAll')}
        </Button>
      }
    >
      {t('finder.withoutPlace', { count: search.unplaced })}
    </Notice>
  );
}

/** An own bazaar, in the app (BazaarCard) */
export function BazaarResultCard(props: BazaarCardProps) {
  return <BazaarCard {...props} parts={APP_CARD_PARTS} />;
}
