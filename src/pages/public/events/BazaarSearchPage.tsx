import { CalendarPlus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Footer } from '../../../components/layout/Footer';
import { Seo } from '../../../components/seo/Seo';
import {
  BazaarFinderHero,
  BazaarResultsHeading,
  BazaarSearchEmpty,
  BazaarsWithoutPlace,
} from '../../../components/events/BazaarSearch';
import { BazaarRow } from '../../../components/events/BazaarRow';
import { LinkList, LinkRow } from '../../../components/ui/link-list';
import {
  BazaarDisplaySwitch,
  BazaarResultsView,
} from '../../../components/events/BazaarResultsView';
import { BazaarAlertSignIn } from '../../../components/events/BazaarAlertButton';
import { useBazaarSearch } from '../../../hooks/useBazaarSearch';
import { CardGridSkeleton, Loading } from '../../../components/ui/loading';
import { usePublicQuery } from '../../../hooks/usePublicQuery';
import { api } from '../../../lib/api/functions';
import type { Doc } from '../../../lib/api/types';
import { useNavigate } from 'react-router-dom';
import { START_PATHS } from '../../../lib/startTargets';

/**
 * Bazaars around a postal code or town for visitors, with the conditions sellers care
 * about. Signed in, the same search sits on /browse-events, with joining.
 */
export function BazaarSearchPage() {
  const { t } = useTranslation('events');
  const events = usePublicQuery(api.events.get, { includePast: true });
  const categories = usePublicQuery(api.categories.getAllCategories, {});
  const search = useBazaarSearch(events as Doc<'events'>[] | undefined, categories);
  const navigate = useNavigate();
  const from = `/bazaars${window.location.search}`;

  return (
    <div className="min-h-screen bg-background">
      <Seo title={t('finder.title')} description={t('finder.lead')} canonical="/bazaars" />
      <BazaarFinderHero search={search} categories={categories}>
        <BazaarDisplaySwitch search={search} />
      </BazaarFinderHero>

      <section
        aria-labelledby="bazaar-results"
        className="mx-auto max-w-5xl space-y-2 px-4 pb-10 pt-6"
      >
        {search.results === undefined ? (
          <Loading>
            <CardGridSkeleton count={3} className="gap-5 sm:grid-cols-2 lg:grid-cols-3" />
          </Loading>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <BazaarResultsHeading search={search} id="bazaar-results" />
              {/* Without results it stands there instead */}
              {search.results.length > 0 && <BazaarAlertSignIn />}
            </div>
            {search.results.length > 0 ? (
              <BazaarResultsView search={search} from={from}>
                <ul className="divide-y border-y">
                  {search.results.map((found) => (
                    <li key={found.event._id}>
                      <BazaarRow found={found} categories={categories} from={from} />
                    </li>
                  ))}
                </ul>
              </BazaarResultsView>
            ) : (
              <BazaarSearchEmpty
                search={search}
                onOrganize={() => navigate(START_PATHS.organizer)}
                alert={<BazaarAlertSignIn hint />}
              />
            )}
            <BazaarsWithoutPlace search={search} />
            {search.results.length > 0 && (
              <LinkList className="mt-8">
                <LinkRow
                  icon={CalendarPlus}
                  to={START_PATHS.organizer}
                  title={t('finder.organizeRow')}
                  text={t('finder.organizeRowText')}
                />
              </LinkList>
            )}
          </>
        )}
      </section>
      <Footer />
    </div>
  );
}
