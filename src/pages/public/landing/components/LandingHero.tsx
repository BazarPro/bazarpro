import '../../../../components/marketing/marketing.css';
import { ArrowRight, CirclePlay, MapPin, Tag } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { MarketingLink } from '../../../../components/marketing/MarketingLink';
import { useMarketing } from '../../../../components/marketing/marketingEnv';
import { DEMO_URL } from '../../../../lib/links';
import { START_PATHS } from '../../../../lib/startTargets';
import type { ReactNode } from 'react';
import { MarketDemo } from './MarketDemo';

export function LandingHero({ demoScene = <MarketDemo /> }: { demoScene?: ReactNode }) {
  const { t } = useTranslation('landing');
  const { isAuthenticated, isDemoMode, app } = useMarketing();
  const demo = (
    <>
      <CirclePlay className="size-4" />
      {t('intent.try')}
    </>
  );
  const SecondaryIcon = isAuthenticated ? Tag : MapPin;
  return (
    <section className="marketing-intro">
      <div className="mx-auto grid max-w-6xl items-center gap-6 px-5 pt-9 pb-5 sm:px-8 sm:pt-12 lg:grid-cols-[1fr_1.04fr] lg:gap-8 lg:pt-10 lg:pb-6 xl:px-4">
        <div className="min-w-0 text-center lg:text-left">
          <p className="marketing-enter text-sm font-semibold text-muted-foreground">
            {t('hero.eyebrow')}
          </p>
          <h1 className="marketing-enter mt-3 font-extrabold text-[clamp(2.1rem,8.5vw,3.25rem)] leading-[1.08] tracking-[-0.04em] lg:text-[clamp(2.75rem,4.2vw,3.5rem)]">
            {t('hero.titleStart')} <br />
            <span className="text-primary">{t('hero.titleHighlight')}</span>
          </h1>
          <p className="marketing-enter mx-auto mt-5 max-w-[28rem] text-balance text-base lg:text-pretty leading-relaxed text-muted-foreground lg:mx-0">
            {t('hero.text')}
          </p>
          <div className="marketing-enter mt-6 flex flex-wrap justify-center gap-2.5 lg:justify-start">
            <MarketingLink
              to={app(START_PATHS.organizer)}
              className="landing-action group bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {isAuthenticated ? t('actions.myEvents') : t('actions.organize')}
              <ArrowRight className="size-5 motion-safe:transition-transform motion-safe:group-hover:translate-x-1" />
            </MarketingLink>
            <MarketingLink
              to={app(isAuthenticated ? START_PATHS.seller : '/bazaars')}
              className="landing-action border border-border bg-card hover:bg-muted"
            >
              <SecondaryIcon className="size-5 text-muted-foreground" />
              {isAuthenticated ? t('actions.myProducts') : t('intent.find')}
            </MarketingLink>
          </div>
          <div className="marketing-enter mt-2">
            {isAuthenticated ? (
              <MarketingLink className="landing-more" to={app('/browse-events')}>
                <MapPin className="size-4" />
                {t('intent.find')}
              </MarketingLink>
            ) : isDemoMode ? (
              <MarketingLink className="landing-more" to={app('/login')}>
                {demo}
              </MarketingLink>
            ) : (
              <a className="landing-more" href={DEMO_URL} target="_blank" rel="noopener">
                {demo}
              </a>
            )}
          </div>
        </div>
        {demoScene}
      </div>
    </section>
  );
}
