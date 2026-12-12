import '../../../../components/marketing/marketing.css';
import { ArrowRight, CirclePlay, MapPin, Tag, ScanLine, Printer, Calculator } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { MarketingLink } from '../../../../components/marketing/MarketingLink';
import { useMarketing } from '../../../../components/marketing/marketingEnv';
import { DEMO_URL } from '../../../../lib/links';
import { START_PATHS } from '../../../../lib/startTargets';
import type { ReactNode } from 'react';
import { MarketDemo } from './MarketDemo';

const benefits = [
  { id: 'labels', icon: Printer, color: 'bg-primary/10 text-primary' },
  { id: 'scan', icon: ScanLine, color: 'bg-tag-soft text-tag-soft-foreground' },
  {
    id: 'payout',
    icon: Calculator,
    color: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  },
] as const;

export function LandingHero({ demoScene = <MarketDemo /> }: { demoScene?: ReactNode }) {
  const { t } = useTranslation('landing');
  const { isAuthenticated, isDemoMode, app } = useMarketing();
  const demo = (
    <>
      <CirclePlay className="size-5" />
      {t('intent.try')}
    </>
  );
  const SecondaryIcon = isAuthenticated ? Tag : MapPin;
  return (
    <section className="marketing-intro">
      <div className="mx-auto grid max-w-6xl items-center gap-6 px-5 pt-9 pb-5 sm:px-8 sm:pt-12 lg:grid-cols-[1fr_1.04fr] lg:gap-8 lg:pt-10 lg:pb-6 xl:px-4">
        <div className="min-w-0 text-center lg:text-left">
          <p className="marketing-enter inline-flex items-center gap-2 text-sm font-bold tracking-widest text-primary uppercase">
            <Tag className="size-4 -rotate-12" />
            {t('hero.eyebrow')}
          </p>
          <h1 className="marketing-enter mt-4 font-extrabold text-[clamp(2.4rem,10.6vw,4.75rem)] leading-[1.04] tracking-[-0.055em] lg:text-[clamp(3.5rem,5.55vw,4.75rem)]">
            {t('hero.titleStart')} <br />
            <span className="relative inline-block text-primary">
              {t('hero.titleHighlight')}
              <svg
                aria-hidden="true"
                viewBox="0 0 310 10"
                className="absolute -bottom-[0.17em] left-0 h-auto w-full fill-tag"
              >
                <path
                  className="marketing-stroke"
                  d="M2 7.5Q112 -4 261 2.5Q305 4 308 7Q308 9 295 8Q154 3 7 10Q-2 10 2 7.5"
                />
              </svg>
            </span>
          </h1>
          <p className="marketing-enter mx-auto mt-7 max-w-[29rem] text-balance text-base sm:text-lg lg:text-pretty leading-relaxed text-muted-foreground lg:mx-0">
            {t('hero.text')}
          </p>
          <div className="marketing-enter mt-6 flex flex-wrap justify-center gap-3 lg:justify-start">
            <MarketingLink
              to={app(START_PATHS.organizer)}
              className="landing-action group bg-primary text-primary-foreground shadow-md shadow-primary/20 hover:bg-primary/90"
            >
              {isAuthenticated ? t('actions.myEvents') : t('actions.organize')}
              <ArrowRight className="size-5 motion-safe:transition-transform motion-safe:group-hover:translate-x-1" />
            </MarketingLink>
            <MarketingLink
              to={app(isAuthenticated ? START_PATHS.seller : '/bazaars')}
              className="landing-action border border-border bg-card shadow-sm hover:border-primary/50"
            >
              <SecondaryIcon className="size-5 text-primary" />
              {isAuthenticated ? t('actions.myProducts') : t('intent.find')}
            </MarketingLink>
          </div>
          <div className="marketing-enter mt-2">
            {isAuthenticated ? (
              <MarketingLink className="landing-more" to={app('/browse-events')}>
                <MapPin className="size-5" />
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
      <div className="border-y bg-card/80">
        <ul className="mx-auto grid max-w-6xl gap-5 px-6 py-7 md:grid-cols-3 md:gap-0 md:divide-x md:px-4 md:py-9">
          {benefits.map(({ id, icon: Icon, color }) => (
            <li key={id} className="flex items-center gap-4 md:px-5 lg:px-8">
              <span className={`grid size-12 shrink-0 place-items-center rounded-2xl ${color}`}>
                <Icon className="size-6" />
              </span>
              <div>
                <h2 className="text-lg font-bold">{t(`hero.${id}.title`)}</h2>
                <p className="text-sm text-muted-foreground">{t(`hero.${id}.text`)}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
