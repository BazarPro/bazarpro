import { fireEvent, render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MarketingProvider,
  type MarketingEnv,
  type MarketingLinkProps,
} from '../../../components/marketing/marketingEnv';
import i18n from '../../../i18n';
import { isLocalizedRoute, localizedPath } from '../../../shared/localizedRoutes';
import { LandingCTA } from '../landing/components/LandingCTA';
import { LandingFeatures } from '../landing/components/LandingFeatures';
import { LandingHero } from '../landing/components/LandingHero';
import { LandingKinds } from '../landing/components/LandingKinds';
import { LandingLabels } from '../landing/components/LandingLabels';
import { AboutPage } from './AboutPage';
import { BazaarTypePage } from './BazaarTypePage';
import { ComparisonPage } from './ComparisonPage';
import { FeaturesPage } from './FeaturesPage';
import { PricingPage } from './PricingPage';

// The frame of a page (head, footer) is the marketing site's own (apps/site, #68)
vi.mock('../../../components/seo/Seo', () => ({ Seo: () => null }));
vi.mock('../../../components/layout/Footer', () => ({ Footer: () => null }));
// Nothing may ask the backend: the static site has no session and no flags
vi.mock('../../../lib/api/react', () => {
  const fail = () => {
    throw new Error('marketing pages must not use the API');
  };
  return { useQuery: fail, useAuthState: fail, useMutation: fail };
});

const APP_URL = 'https://app.example.org';

function PlainLink({ to, ...props }: MarketingLinkProps) {
  return <a href={to} {...props} />;
}

/** As on the marketing site: no router, links into the app on its own domain. */
const siteEnv = (locale: 'de' | 'en'): MarketingEnv => ({
  isAuthenticated: false,
  registrationOpen: true,
  isDemoMode: false,
  page: (path) => localizedPath(path, locale),
  app: (path) => `${APP_URL}${path}`,
  Link: PlainLink,
  navigate: () => {},
});

const PAGES: [string, () => ReactElement][] = [
  ['landing hero', () => <LandingHero />],
  ['landing labels', () => <LandingLabels />],
  ['landing kinds', () => <LandingKinds />],
  ['landing features', () => <LandingFeatures compact />],
  ['landing cta', () => <LandingCTA />],
  ['features', () => <FeaturesPage />],
  ['pricing', () => <PricingPage />],
  ['about', () => <AboutPage />],
  ['comparison', () => <ComparisonPage />],
  ['kids bazaar', () => <BazaarTypePage type="kidsBazaar" />],
];

describe.each(['de', 'en'] as const)('marketing pages without router in %s', (locale) => {
  beforeEach(async () => {
    await i18n.changeLanguage(locale);
    vi.stubGlobal(
      'matchMedia',
      (query: string) =>
        ({
          matches: false,
          media: query,
          addEventListener() {},
          removeEventListener() {},
        }) as unknown as MediaQueryList
    );
  });

  it('shows one bike example at a time when switching roles by click or keyboard', () => {
    const { getByRole, getAllByRole } = render(
      <MarketingProvider value={siteEnv(locale)}>
        <LandingFeatures compact />
      </MarketingProvider>
    );
    const [organizer, seller, visitor] = getAllByRole('tab');
    expect(getByRole('tabpanel')).toHaveAccessibleName(organizer.textContent!);
    fireEvent.click(seller);
    expect(getByRole('tabpanel')).toHaveAccessibleName(seller.textContent!);
    fireEvent.keyDown(seller, { key: 'ArrowRight' });
    expect(visitor).toHaveFocus();
    expect(getByRole('tabpanel')).toHaveAccessibleName(visitor.textContent!);
    expect(getByRole('link')).toHaveAttribute('href', localizedPath('/features', locale));
  });

  it.each(PAGES)('%s links into the app or to marketing pages in its language', (_, page) => {
    const { container } = render(
      <MarketingProvider value={siteEnv(locale)}>{page()}</MarketingProvider>
    );
    const hrefs = [...container.querySelectorAll('a[href]')].map(
      (link) => link.getAttribute('href')!
    );
    expect(hrefs.length).toBeGreaterThan(0);
    for (const href of hrefs) {
      if (/^(https?:|mailto:)/.test(href)) continue;
      // A section of the same page (the game on /features, the example on /vergleich)
      if (href.startsWith('#')) {
        expect(container.querySelector(href), href).not.toBeNull();
        continue;
      }
      // Anything else is a marketing page, in the language of the page
      const [path] = href.split('#');
      expect(isLocalizedRoute(localizedPath(path, 'de')), href).toBe(true);
      expect(localizedPath(path, locale), href).toBe(path);
    }
  });
});

describe('start buttons', () => {
  it('lead to the start routes of the app, which decide on arrival', async () => {
    await i18n.changeLanguage('de');
    const { container } = render(
      <MarketingProvider value={siteEnv('de')}>
        <LandingCTA />
      </MarketingProvider>
    );
    const hrefs = [...container.querySelectorAll('a[href]')].map((a) => a.getAttribute('href'));
    expect(hrefs).toContain(`${APP_URL}/start/organizer`);
    expect(hrefs).toContain(`${APP_URL}/start/seller`);
  });
});
