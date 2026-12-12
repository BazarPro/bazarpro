import { Moon, Sun } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { BrandMark } from '@app/components/layout/BrandMark';
import { MarketingLink } from '@app/components/marketing/MarketingLink';
import { useMarketing } from '@app/components/marketing/marketingEnv';
import { Button } from '@app/components/ui/button';
import { START_PATHS } from '@app/lib/startTargets';
import { LOCALE_NAMES, type Locale } from '@app/shared/constants';
import { SiteRoot } from './SiteRoot';

export interface LanguageVersion {
  locale: Locale;
  href: string;
}

interface SiteHeaderProps {
  locale: Locale;
  /** The page in the other languages */
  versions: LanguageVersion[];
  /** Across the whole width, like the app's bar on every page but the start page */
  wide: boolean;
}

/** The bar of the app for visitors: logo, sign-in, language and light/dark, without JS. */
export function SiteHeader(props: SiteHeaderProps) {
  return (
    <SiteRoot locale={props.locale}>
      <HeaderBar {...props} />
    </SiteRoot>
  );
}

function HeaderBar({ versions, wide }: SiteHeaderProps) {
  const { t } = useTranslation();
  const { page, app } = useMarketing();
  return (
    <header className="sticky top-0 z-50 border-b bg-background">
      <div
        className={`flex items-center justify-between gap-3 px-4 py-4 ${wide ? '' : 'container mx-auto'}`}
      >
        <MarketingLink to={page('/')} className="flex min-w-0 items-center gap-2">
          <BrandMark />
          {/* The word mark of BrandLogo, which asks the backend for the instance's name */}
          <span className="truncate font-display text-lg font-extrabold tracking-tight min-[360px]:text-[1.375rem]">
            Bazar<span className="text-primary dark:text-tag">Pro</span>
          </span>
        </MarketingLink>

        <div className="flex shrink-0 items-center gap-2 sm:gap-4">
          <Button asChild>
            <MarketingLink to={app('/login')}>{t('header.login')}</MarketingLink>
          </Button>
          <Button asChild variant="ghost" className="hidden md:inline-flex">
            <MarketingLink to={app(START_PATHS.seller)}>{t('header.register')}</MarketingLink>
          </Button>
          {versions.map((version) => (
            <a
              key={version.locale}
              href={version.href}
              hrefLang={version.locale}
              lang={version.locale}
              className="text-sm font-semibold uppercase text-muted-foreground hover:text-primary"
              title={LOCALE_NAMES[version.locale]}
            >
              {version.locale}
            </a>
          ))}
          {/* Switched by the script of Base.astro, which also remembers the choice */}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="rounded-full"
            data-theme-toggle
            aria-label={t('theme.title')}
            title={t('theme.title')}
          >
            <Sun className="h-5 w-5 dark:hidden" />
            <Moon className="hidden h-5 w-5 dark:block" />
          </Button>
        </div>
      </div>
    </header>
  );
}
