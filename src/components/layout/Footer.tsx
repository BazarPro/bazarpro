import { Link } from 'react-router-dom';
import { useInstanceConfig } from '../../hooks/useInstanceConfig';
import { BAZARPRO_URL, DEMO_URL, docsUrl } from '../../lib/links';
import { BrandLogo } from './BrandLogo';
import { useTranslation } from 'react-i18next';
import { LanguageSelect } from './LanguageSwitcher';
import { LanguageVersionLinks } from './LanguageVersions';
import { useLocalizedPath } from '../../i18n/useLocale';
import { EVENT_TYPES } from '../../lib/eventTypes';
import { BAZAAR_TYPE_PAGES, COMPARISON_PAGE, SWITCH_PAGE } from '../../shared/localizedRoutes';

export function Footer() {
  const { t, i18n } = useTranslation();
  const currentYear = new Date().getFullYear();
  const { isSingle, brand, contactEmail } = useInstanceConfig();
  const localized = useLocalizedPath();
  // A self-hosted instance does not serve the BazarPro marketing pages
  const showMarketingLinks = !isSingle;

  return (
    <footer className="py-12 border-t">
      <div className="@container container mx-auto px-4">
        <div
          className={
            showMarketingLinks
              ? 'grid gap-8 @min-[17rem]:grid-cols-2 @min-[46rem]:grid-cols-5'
              : 'grid gap-8 md:grid-cols-4'
          }
        >
          <div
            className={
              showMarketingLinks ? '@min-[17rem]:col-span-2 @min-[46rem]:col-span-1' : undefined
            }
          >
            <Link
              to={localized('/')}
              className="flex items-center gap-2 mb-4 hover:opacity-80 transition-opacity"
            >
              <BrandLogo />
            </Link>
            <p className="text-sm text-muted-foreground">
              {isSingle
                ? contactEmail && (
                    <a href={`mailto:${contactEmail}`} className="hover:text-primary">
                      {contactEmail}
                    </a>
                  )
                : t('footer.tagline')}
            </p>
          </div>
          <div>
            <h4 className="mb-4">{t('footer.product')}</h4>
            <ul className="space-y-2 text-sm text-muted-foreground">
              {showMarketingLinks && (
                <>
                  <li>
                    <Link to={localized('/features')} className="hover:text-primary">
                      {t('footer.features')}
                    </Link>
                  </li>
                  <li>
                    <Link
                      to={localized('/features') + '#universal-labels'}
                      className="hover:text-primary"
                    >
                      {t('footer.labels')}
                    </Link>
                  </li>
                  <li>
                    <Link to="/bazaars" className="hover:text-primary">
                      {t('footer.bazaars')}
                    </Link>
                  </li>
                  <li>
                    <a
                      href={DEMO_URL}
                      target="_blank"
                      rel="noopener"
                      className="hover:text-primary"
                    >
                      {t('footer.demo')}
                    </a>
                  </li>
                  <li>
                    <Link to={localized('/pricing')} className="hover:text-primary">
                      {t('footer.pricing')}
                    </Link>
                  </li>
                </>
              )}
              <li>
                <a
                  href={docsUrl(i18n.resolvedLanguage)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-primary"
                >
                  {t('footer.docs')}
                </a>
              </li>
            </ul>
          </div>
          {/* One page per kind of bazaar and the comparison, also for search engines */}
          {showMarketingLinks && (
            <div>
              <h4 className="mb-4">{t('footer.kinds')}</h4>
              <ul className="space-y-2 text-sm text-muted-foreground">
                {EVENT_TYPES.map((kind) => (
                  <li key={kind.id}>
                    <Link to={localized(BAZAAR_TYPE_PAGES[kind.id])} className="hover:text-primary">
                      {t(`footer.${kind.id}`)}
                    </Link>
                  </li>
                ))}
                <li>
                  <Link to={localized(COMPARISON_PAGE)} className="hover:text-primary">
                    {t('footer.comparison')}
                  </Link>
                </li>
                <li>
                  <Link to={localized(SWITCH_PAGE)} className="hover:text-primary">
                    {t('footer.switching')}
                  </Link>
                </li>
              </ul>
            </div>
          )}
          <div>
            <h4 className="mb-4">{isSingle ? t('footer.contact') : t('footer.company')}</h4>
            <ul className="space-y-2 text-sm text-muted-foreground">
              {showMarketingLinks && (
                <li>
                  <Link to={localized('/about')} className="hover:text-primary">
                    {t('footer.about')}
                  </Link>
                </li>
              )}
              <li>
                <Link to={localized('/contact')} className="hover:text-primary">
                  {t('footer.contact')}
                </Link>
              </li>
              {!isSingle && (
                <li>
                  <a
                    href="https://github.com/BazarPro/bazarpro"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-primary"
                  >
                    GitHub
                  </a>
                </li>
              )}
            </ul>
          </div>
          <div>
            <h4 className="mb-4">{t('footer.legal')}</h4>
            <ul className="space-y-2 text-sm text-muted-foreground">
              <li>
                <Link to="/privacy" className="hover:text-primary">
                  {t('footer.privacy')}
                </Link>
              </li>
              <li>
                <Link to="/terms" className="hover:text-primary">
                  {t('footer.terms')}
                </Link>
              </li>
              <li>
                <Link to="/imprint" className="hover:text-primary">
                  {t('footer.imprint')}
                </Link>
              </li>
            </ul>
          </div>
        </div>
        <div className="mt-12 pt-8 border-t text-center text-sm text-muted-foreground">
          <LanguageSelect className="mb-4" />
          {/* The same choice as plain links, for search engines and screen readers only:
              shown as well, English would be offered twice */}
          <LanguageVersionLinks className="sr-only" />
          {isSingle ? (
            <p>
              © {currentYear} {brand} · {t('footer.poweredBy')}{' '}
              <a
                href={BAZARPRO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:text-primary"
              >
                BazarPro
              </a>
            </p>
          ) : (
            <p>{t('footer.rights', { year: currentYear })}</p>
          )}
          {import.meta.env.VITE_APP_VERSION && (
            <p className="mt-1 text-xs opacity-50">
              {t('footer.version', { version: import.meta.env.VITE_APP_VERSION })}
            </p>
          )}
        </div>
      </div>
    </footer>
  );
}
