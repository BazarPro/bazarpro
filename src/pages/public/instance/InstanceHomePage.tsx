import { APP_CARD_PARTS } from '../../../components/events/appCardParts';
import { pictureSources } from '../../../lib/pictures';
import { useState, type ReactNode } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api } from '../../../lib/api/functions';
import { Footer } from '../../../components/layout/Footer';
import { Seo } from '../../../components/seo/Seo';
import { Button } from '../../../components/ui/button';
import { BrandMark } from '../../../components/layout/BrandMark';
import { PageSkeleton } from '../../../components/ui/loading';
import { usePublicQuery } from '../../../hooks/usePublicQuery';
import { useAuthState, useQuery } from '../../../lib/api/react';
import { useInstanceConfig } from '../../../hooks/useInstanceConfig';
import { useFeatureFlags, useRegistrationOpen } from '../../../hooks/useFeatureFlags';
import { LandingEventsSection } from '../../../components/events/LandingEventsSection';
import { useTranslation } from 'react-i18next';
import { BAZARPRO_URL } from '../../../lib/links';
import { runtimeConfig } from '../../../lib/runtimeConfig';

/**
 * Start page of an instance without a marketing site. Self-hosted (`single` mode): the
 * association with its bazaars; admins can make it lead straight to the running or next
 * bazaar instead. The demo and the review apps: a way into the app, and to bazarpro.de.
 */
export function InstanceHomePage() {
  const config = useQuery(api.instance.getConfig, {});
  const current = useQuery(api.instance.getCurrentEvent, {});
  if (config === undefined || current === undefined) {
    return <PageSkeleton variant="grid" className="px-4 py-12" />;
  }
  if (runtimeConfig.mode === 'single' && config.startPage === 'currentEvent' && current) {
    return <Navigate to={`/public-events/${current._id}`} replace />;
  }
  return (
    <StartPage
      // Without a running or upcoming bazaar, show the past ones
      showPast={!current}
      welcome={runtimeConfig.mode === 'single' ? <InstanceWelcome /> : <PlatformWelcome />}
    />
  );
}

/** `/browse-events` of a self-hosted instance: there is only the current bazaar. */
export function CurrentBazaarRedirect() {
  const current = useQuery(api.instance.getCurrentEvent, {});
  if (current === undefined) {
    return <PageSkeleton variant="detail" className="px-4 py-8" />;
  }
  return <Navigate to={current ? `/public-events/${current._id}` : '/'} replace />;
}

function StartPage({ showPast, welcome }: { showPast: boolean; welcome: ReactNode }) {
  const { isAuthenticated } = useAuthState();
  const [includePast, setIncludePast] = useState(showPast);
  const events = usePublicQuery(api.events.get, { includePast });
  const categories = usePublicQuery(api.categories.getAllCategories, {});

  return (
    <div className="min-h-screen bg-background">
      {welcome}

      {/* `/#events-section`: where the app leads visitors to the list */}
      <div id="events-section" className="scroll-mt-16">
        <LandingEventsSection
          events={events}
          categories={categories}
          includePast={includePast}
          onIncludePastChange={setIncludePast}
          card={APP_CARD_PARTS}
          createEventHref={isAuthenticated ? '/my-events' : '/login'}
        />
      </div>

      <Footer />
    </div>
  );
}

function Welcome({
  picture,
  title,
  text,
  children,
}: {
  picture: ReactNode;
  title: string;
  text: string;
  /** The buttons */
  children: ReactNode;
}) {
  return (
    <section className="container mx-auto px-4 py-12 md:py-20 text-center">
      {picture}
      <h1 className="text-3xl md:text-5xl font-bold mb-4">{title}</h1>
      <p className="text-muted-foreground max-w-xl mx-auto mb-8">{text}</p>
      <div className="flex flex-col sm:flex-row gap-3 justify-center">{children}</div>
    </section>
  );
}

function InstanceWelcome() {
  const navigate = useNavigate();
  const { isAuthenticated } = useAuthState();
  const { name, logoUrl } = useInstanceConfig();
  const { t } = useTranslation('public');
  const title = name || t('instance.fallbackName');

  return (
    <>
      <Seo
        title={title}
        description={t('instance.seoDescription', { name: title })}
        canonical="/"
      />
      <Welcome
        picture={
          logoUrl ? (
            <img
              {...pictureSources(logoUrl, '320px')}
              alt=""
              className="mx-auto mb-6 h-20 w-auto object-contain"
            />
          ) : (
            <BrandMark className="mx-auto mb-6 h-16 w-16" />
          )
        }
        title={title}
        text={t('instance.text')}
      >
        {isAuthenticated ? (
          <Button size="lg" onClick={() => navigate('/my-products')}>
            {t('instance.myProducts')}
          </Button>
        ) : (
          <SignInButtons />
        )}
      </Welcome>
    </>
  );
}

/** The demo instance and the review apps, which have no marketing site of their own. */
function PlatformWelcome() {
  const { isDemoMode } = useFeatureFlags();
  const { t } = useTranslation('public');
  const title = isDemoMode ? t('platform.demoTitle') : t('platform.title');
  const text = isDemoMode ? t('platform.demoText') : t('instance.text');

  return (
    <>
      <Seo title={isDemoMode ? `${title} – Demo` : title} description={text} canonical="/" />
      <Welcome picture={<BrandMark className="mx-auto mb-6 h-16 w-16" />} title={title} text={text}>
        {isDemoMode ? (
          // The login offers the demo accounts (DemoAccounts)
          <Button asChild size="lg">
            <Link to="/login">{t('platform.demoStart')}</Link>
          </Button>
        ) : (
          <SignInButtons />
        )}
        <Button asChild size="lg" variant="outline">
          <a href={BAZARPRO_URL}>{t('platform.website')}</a>
        </Button>
      </Welcome>
    </>
  );
}

function SignInButtons() {
  const navigate = useNavigate();
  const registrationOpen = useRegistrationOpen();
  const { t } = useTranslation('public');
  return (
    <>
      {registrationOpen && (
        <Button size="lg" onClick={() => navigate('/register?role=participant')}>
          {t('instance.register')}
        </Button>
      )}
      <Button
        size="lg"
        variant={registrationOpen ? 'outline' : 'default'}
        onClick={() => navigate('/login')}
      >
        {t('instance.login')}
      </Button>
    </>
  );
}
