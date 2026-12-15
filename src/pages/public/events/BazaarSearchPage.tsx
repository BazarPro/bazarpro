import { useTranslation } from 'react-i18next';
import { Footer } from '../../../components/layout/Footer';
import { Seo } from '../../../components/seo/Seo';
import {
  BazaarFinderHero,
  BazaarResultCard,
  BazaarResultsHeading,
  BazaarSearchEmpty,
} from '../../../components/events/BazaarSearch';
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

  return (
    <div className="min-h-screen bg-background">
      <Seo title={t('finder.title')} description={t('finder.lead')} canonical="/bazaars" />
      <BazaarFinderHero search={search} categories={categories} />

      <section aria-labelledby="bazaar-results" className="mx-auto max-w-5xl space-y-4 px-4 py-8">
        {search.results === undefined ? (
          <Loading>
            <CardGridSkeleton count={3} className="gap-5 sm:grid-cols-2 lg:grid-cols-3" />
          </Loading>
        ) : (
          <>
            <BazaarResultsHeading search={search} id="bazaar-results" />
            {search.results.length > 0 ? (
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {search.results.map((found) => (
                  <BazaarResultCard
                    key={found.event._id}
                    found={found}
                    categories={categories}
                    from={`/bazaars${window.location.search}`}
                  />
                ))}
              </div>
            ) : (
              <BazaarSearchEmpty
                search={search}
                onOrganize={() => navigate(START_PATHS.organizer)}
              />
            )}
          </>
        )}
      </section>
      <Footer />
    </div>
  );
}
