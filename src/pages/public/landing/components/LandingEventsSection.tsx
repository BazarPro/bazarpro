import { sectionTitle } from '../../../../components/marketing/headings';
import { Calendar, MapPin, Search } from 'lucide-react';
import { useState } from 'react';
import { Input } from '../../../../components/ui/input';
import { Button } from '../../../../components/ui/button';
import { ScrollRow } from '../../../../components/ui/scroll-row';
import type { Doc } from '../../../../lib/api/types';
import { BazaarCard, type BazaarCardParts } from '../../../../components/events/BazaarCard';
import { Checkbox } from '../../../../components/ui/checkbox';
import { Label } from '../../../../components/ui/label';
import { MarketingLink } from '../../../../components/marketing/MarketingLink';
import { useMarketing } from '../../../../components/marketing/marketingEnv';
import { START_PATHS } from '../../../../lib/startTargets';
import { CardGridSkeleton, Loading } from '../../../../components/ui/loading';
import { useTranslation } from 'react-i18next';

interface LandingEventsSectionProps {
  /** undefined while loading */
  events: Doc<'events'>[] | undefined;
  /** To name what each bazaar is for; undefined while loading */
  categories: readonly Doc<'categories'>[] | undefined;
  includePast: boolean;
  onIncludePastChange: (include: boolean) => void;
  /** Where "Basar anlegen" leads without events; by default the start for organizers */
  createEventHref?: string;
  /** Picture and link of the cards: APP_CARD_PARTS in the app, others on the marketing site */
  card: BazaarCardParts;
  /** The marketing site could not reach the backend: a way to the bazaar search instead */
  failed?: boolean;
}

export function LandingEventsSection({
  events,
  categories,
  includePast,
  onIncludePastChange,
  createEventHref,
  card,
  failed,
}: LandingEventsSectionProps) {
  const { t } = useTranslation('landing');
  const { app, navigate } = useMarketing();
  const [place, setPlace] = useState('');

  return (
    <section className="py-14 sm:py-20">
      <div className="container mx-auto px-4">
        <div className="max-w-3xl mx-auto text-center mb-12 space-y-4">
          <p className="text-sm font-semibold uppercase tracking-wider text-primary">
            {t('events.badge')}
          </p>
          <h2 className={sectionTitle}>{t('events.title')}</h2>
          <p className="text-muted-foreground">{t('events.text')}</p>

          {/* Straight to the search around a place; a plain form where no script runs */}
          <form
            role="search"
            action={app('/bazaars')}
            method="get"
            onSubmit={(submit) => {
              submit.preventDefault();
              const query = place.trim();
              navigate(app(query ? `/bazaars?q=${encodeURIComponent(query)}` : '/bazaars'));
            }}
            className="mx-auto flex max-w-md gap-2 pt-2"
          >
            <div className="relative min-w-0 flex-1">
              <MapPin className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-primary" />
              <Input
                name="q"
                value={place}
                onChange={(change) => setPlace(change.target.value)}
                placeholder={t('events.where')}
                aria-label={t('events.where')}
                className="h-11 bg-card pl-9"
              />
            </div>
            <Button type="submit" className="h-11">
              <Search />
              {t('events.nearby')}
            </Button>
          </form>

          <div className="flex items-center justify-center gap-3">
            <div className="flex items-center space-x-2 bg-background border px-3 py-1.5 rounded-full shadow-sm">
              <Checkbox
                id="include-past"
                checked={includePast}
                onCheckedChange={(checked) => onIncludePastChange(!!checked)}
              />
              <Label htmlFor="include-past" className="cursor-pointer text-xs font-medium">
                {t('events.showPast')}
              </Label>
            </div>
          </div>
        </div>

        {failed ? (
          <div className="mx-auto flex max-w-2xl flex-col items-center gap-5 rounded-3xl border bg-card p-6 text-center shadow-sm sm:flex-row sm:p-8 sm:text-left">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <Search className="h-7 w-7" />
            </span>
            <p className="flex-1 font-semibold">{t('events.unavailable')}</p>
            <Button asChild className="shrink-0">
              <MarketingLink to={app('/bazaars')}>{t('events.toSearch')}</MarketingLink>
            </Button>
          </div>
        ) : events === undefined ? (
          <Loading className="max-w-6xl mx-auto">
            <CardGridSkeleton count={3} />
          </Loading>
        ) : events.length > 0 ? (
          <div className="max-w-6xl mx-auto">
            {/* A new row with the toggle: a snapping row would stay on the card it showed */}
            <ScrollRow
              key={String(includePast)}
              contentKey={events.length}
              className="items-stretch gap-6 scroll-px-2 px-2 pb-6"
            >
              {events.map((event) => (
                // The same card as the bazaar search, so a bazaar looks alike everywhere
                <div
                  key={event._id}
                  data-landing-event-card
                  className="snap-start shrink-0 w-[85%] sm:w-[70%] md:w-[45%] lg:w-[35%] xl:w-[30%] self-stretch"
                >
                  <BazaarCard found={{ event }} categories={categories} from="/" parts={card} />
                </div>
              ))}
            </ScrollRow>
          </div>
        ) : (
          <div className="mx-auto flex max-w-2xl flex-col items-center gap-5 rounded-3xl border bg-card p-6 text-center shadow-sm sm:flex-row sm:p-8 sm:text-left">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <Calendar className="h-7 w-7" />
            </span>
            <div className="flex-1 space-y-1">
              <h3 className="text-lg font-bold">
                {includePast ? t('events.emptyPast') : t('events.empty')}
              </h3>
              <p className="text-sm text-muted-foreground">{t('events.emptyText')}</p>
            </div>
            <Button asChild className="shrink-0">
              <MarketingLink to={createEventHref ?? app(START_PATHS.organizer)}>
                {t('events.create')}
              </MarketingLink>
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}
