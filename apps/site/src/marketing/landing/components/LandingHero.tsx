import { pageTitle } from '@app/components/marketing/headings';
import { primaryAction, secondaryAction } from '../../actions';
import '@app/components/marketing/marketing.css';
import { ArrowRight, CirclePlay, MapPin, Tag } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { MarketingLink } from '@app/components/marketing/MarketingLink';
import { useMarketing } from '@app/components/marketing/marketingEnv';
import { DEMO_URL } from '@app/lib/links';
import { START_PATHS } from '@app/lib/startTargets';
import type { ReactNode } from 'react';
import { MarketDemo } from './MarketDemo';

export function LandingHero({ demoScene = <MarketDemo /> }: { demoScene?: ReactNode }) {
  const { t } = useTranslation('landing');
  const { app } = useMarketing();
  return (
    <section className="marketing-intro site-hero">
      <div className="mx-auto grid max-w-6xl items-center gap-6 px-5 pt-9 pb-5 sm:px-8 sm:pt-12 lg:grid-cols-[1fr_1.04fr] lg:gap-8 lg:py-14 xl:px-4">
        <div className="min-w-0 text-center lg:text-left">
          <p className="inline-flex items-center gap-2 rounded-full bg-primary/10 px-3 py-1.5 text-sm font-semibold text-primary">
            <Tag className="size-4" /> {t('hero.eyebrow')}
          </p>
          <h1 className={`mt-4 ${pageTitle}`}>
            {t('hero.titleStart')} <br />
            <span className="text-primary">{t('hero.titleHighlight')}</span>
          </h1>
          <p className="mx-auto mt-5 max-w-[28rem] text-balance text-base lg:text-pretty leading-relaxed text-muted-foreground lg:mx-0">
            {t('hero.text')}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2.5 lg:justify-start">
            <MarketingLink to={app(START_PATHS.organizer)} className={primaryAction}>
              {t('actions.organize')}
              <ArrowRight className="size-5 motion-safe:transition-transform motion-safe:group-hover:translate-x-1" />
            </MarketingLink>
            <MarketingLink to={app('/bazaars')} className={secondaryAction}>
              <MapPin className="size-5 text-muted-foreground" />
              {t('intent.find')}
            </MarketingLink>
          </div>
          <div className="mt-2">
            <a className="landing-more" href={DEMO_URL} target="_blank" rel="noopener">
              <CirclePlay className="size-4" />
              {t('intent.try')}
            </a>
          </div>
        </div>
        {demoScene}
      </div>
    </section>
  );
}
