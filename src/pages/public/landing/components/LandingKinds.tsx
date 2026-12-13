import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { MarketPoster } from '../../../../components/illustrations/MarketScene';
import { EVENT_TYPES } from '../../../../lib/eventTypes';
import { MarketingLink } from '../../../../components/marketing/MarketingLink';
import { useMarketing } from '../../../../components/marketing/marketingEnv';
import { BAZAAR_TYPE_PAGES } from '../../../../shared/localizedRoutes';

/** Each card links to its guide and offers a direct start with that template. */
export function LandingKinds() {
  const { t } = useTranslation(['landing', 'organizer']);
  const { page, app } = useMarketing();
  return (
    <section id="kinds-section" className="scroll-mt-20 bg-muted/30 py-14 sm:py-20">
      <div className="container mx-auto px-4">
        <div className="marketing-reveal mx-auto mb-8 max-w-2xl space-y-3 text-center sm:mb-12">
          <p className="text-sm font-semibold uppercase tracking-wider text-primary">
            {t('landing:kinds.eyebrow')}
          </p>
          <h2 className="text-balance text-3xl font-bold tracking-tight sm:text-4xl md:text-5xl">
            {t('landing:kinds.title')}
          </h2>
          <p className="text-pretty text-lg text-muted-foreground">{t('landing:kinds.text')}</p>
        </div>
        <div className="mx-auto grid max-w-6xl gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {EVENT_TYPES.map((type) => {
            return (
              <article
                key={type.id}
                className="marketing-reveal group flex flex-col overflow-hidden rounded-3xl border bg-card shadow-sm transition-shadow hover:shadow-lg"
              >
                <MarketingLink
                  to={page(BAZAAR_TYPE_PAGES[type.id])}
                  className="flex flex-1 flex-col"
                >
                  <MarketPoster kind={type.item} className="aspect-[16/11]" />
                  <div className="flex flex-1 flex-col gap-2 p-5">
                    <h3 className="text-xl font-bold">
                      {t(`organizer:eventTypes.${type.id}.title`)}
                    </h3>
                    <p className="text-sm leading-relaxed text-muted-foreground">
                      {t(`organizer:eventTypes.${type.id}.text`)}
                    </p>
                    <span className="mt-auto flex items-center gap-1 pt-2 text-sm font-semibold text-primary">
                      {t('landing:kinds.more')}
                      <ArrowRight className="size-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-1" />
                    </span>
                  </div>
                </MarketingLink>
                <MarketingLink
                  to={app(`/events/new?type=${type.id}`)}
                  className="mx-5 mb-5 rounded-xl bg-primary/10 px-2 py-3 text-center text-sm font-semibold text-primary hover:bg-primary/15"
                >
                  {t('landing:kinds.start')}
                </MarketingLink>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
