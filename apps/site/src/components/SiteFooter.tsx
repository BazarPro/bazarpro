import { useTranslation } from 'react-i18next';
import { BrandMark } from '@app/components/layout/BrandMark';
import { MarketingLink } from '@app/components/marketing/MarketingLink';
import { useMarketing } from '@app/components/marketing/marketingEnv';
import { EVENT_TYPES } from '@app/lib/eventTypes';
import { DEMO_URL, docsUrl, GITHUB_URL } from '@app/lib/links';
import { LOCALE_NAMES, type Locale } from '@app/shared/constants';
import { BAZAAR_TYPE_PAGES, COMPARISON_PAGE, SWITCH_PAGE } from '@app/shared/localizedRoutes';
import type { LanguageVersion } from './SiteHeader';
import { SiteRoot } from './SiteRoot';

interface SiteFooterProps {
  locale: Locale;
  /** The page in the other languages */
  versions: LanguageVersion[];
}

/**
 * The footer of the app on the platform (components/layout/Footer.tsx). Bazaar search and
 * legal texts are pages of the app (#65); the choice of language is plain links.
 */
export function SiteFooter(props: SiteFooterProps) {
  return (
    <SiteRoot locale={props.locale}>
      <FooterContent {...props} />
    </SiteRoot>
  );
}

const linkClass = 'hover:text-primary';

function FooterContent({ locale, versions }: SiteFooterProps) {
  const { t } = useTranslation();
  const { page, app } = useMarketing();
  return (
    <footer className="border-t py-12">
      <div className="container mx-auto px-4">
        <div className="grid grid-cols-2 gap-8 md:grid-cols-5">
          <div className="col-span-2 md:col-span-1">
            <MarketingLink
              to={page('/')}
              className="mb-4 flex items-center gap-2 transition-opacity hover:opacity-80"
            >
              <BrandMark />
              <span className="font-display text-[1.375rem] font-extrabold tracking-tight">
                Bazar<span className="text-primary dark:text-tag">Pro</span>
              </span>
            </MarketingLink>
            <p className="text-sm text-muted-foreground">{t('footer.tagline')}</p>
          </div>
          <div>
            <h2 className="mb-4 text-base">{t('footer.product')}</h2>
            <ul className="space-y-2 text-sm text-muted-foreground">
              <li>
                <MarketingLink to={page('/features')} className={linkClass}>
                  {t('footer.features')}
                </MarketingLink>
              </li>
              <li>
                <MarketingLink to={page('/features') + '#universal-labels'} className={linkClass}>
                  {t('footer.labels')}
                </MarketingLink>
              </li>
              <li>
                <MarketingLink to={app('/bazaars')} className={linkClass}>
                  {t('footer.bazaars')}
                </MarketingLink>
              </li>
              <li>
                <a href={DEMO_URL} target="_blank" rel="noopener" className={linkClass}>
                  {t('footer.demo')}
                </a>
              </li>
              <li>
                <MarketingLink to={page('/pricing')} className={linkClass}>
                  {t('footer.pricing')}
                </MarketingLink>
              </li>
              <li>
                <a
                  href={docsUrl(locale)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={linkClass}
                >
                  {t('footer.docs')}
                </a>
              </li>
            </ul>
          </div>
          <div>
            <h2 className="mb-4 text-base">{t('footer.kinds')}</h2>
            <ul className="space-y-2 text-sm text-muted-foreground">
              {EVENT_TYPES.map((kind) => (
                <li key={kind.id}>
                  <MarketingLink to={page(BAZAAR_TYPE_PAGES[kind.id])} className={linkClass}>
                    {t(`footer.${kind.id}`)}
                  </MarketingLink>
                </li>
              ))}
              <li>
                <MarketingLink to={page(COMPARISON_PAGE)} className={linkClass}>
                  {t('footer.comparison')}
                </MarketingLink>
              </li>
              <li>
                <MarketingLink to={page(SWITCH_PAGE)} className={linkClass}>
                  {t('footer.switching')}
                </MarketingLink>
              </li>
            </ul>
          </div>
          <div>
            <h2 className="mb-4 text-base">{t('footer.company')}</h2>
            <ul className="space-y-2 text-sm text-muted-foreground">
              <li>
                <MarketingLink to={page('/about')} className={linkClass}>
                  {t('footer.about')}
                </MarketingLink>
              </li>
              <li>
                <MarketingLink to={page('/contact')} className={linkClass}>
                  {t('footer.contact')}
                </MarketingLink>
              </li>
              <li>
                <a
                  href={GITHUB_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={linkClass}
                >
                  GitHub
                </a>
              </li>
            </ul>
          </div>
          <div>
            <h2 className="mb-4 text-base">{t('footer.legal')}</h2>
            <ul className="space-y-2 text-sm text-muted-foreground">
              <li>
                <MarketingLink to={app('/privacy')} className={linkClass}>
                  {t('footer.privacy')}
                </MarketingLink>
              </li>
              <li>
                <MarketingLink to={app('/terms')} className={linkClass}>
                  {t('footer.terms')}
                </MarketingLink>
              </li>
              <li>
                <MarketingLink to={app('/imprint')} className={linkClass}>
                  {t('footer.imprint')}
                </MarketingLink>
              </li>
            </ul>
          </div>
        </div>
        <div className="mt-12 border-t pt-8 text-center text-sm text-muted-foreground">
          {versions.length > 0 && (
            <p className="mb-4">
              {t('language.versions')}{' '}
              {versions.map((version) => (
                <a
                  key={version.locale}
                  href={version.href}
                  hrefLang={version.locale}
                  lang={version.locale}
                  className="font-semibold underline-offset-4 hover:text-primary hover:underline"
                >
                  {LOCALE_NAMES[version.locale]}
                </a>
              ))}
            </p>
          )}
          <p>{t('footer.rights', { year: new Date().getFullYear() })}</p>
        </div>
      </div>
    </footer>
  );
}
