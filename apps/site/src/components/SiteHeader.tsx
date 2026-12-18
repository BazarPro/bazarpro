import { ArrowUpRight, Globe2, Menu, Moon, Sun } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { BrandMark } from '@app/components/layout/BrandMark';
import { MarketingLink } from '@app/components/marketing/MarketingLink';
import { useMarketing } from '@app/components/marketing/marketingEnv';
import { DEMO_URL } from '@app/lib/links';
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
}

export function SiteHeader(props: SiteHeaderProps) {
  return (
    <SiteRoot locale={props.locale}>
      <HeaderBar {...props} />
    </SiteRoot>
  );
}

function HeaderBar({ versions }: SiteHeaderProps) {
  const { t } = useTranslation(['common', 'landing']);
  const { page, app } = useMarketing();
  const links = (
    <nav className="flex flex-col gap-1 text-sm font-semibold lg:flex-row lg:items-center lg:gap-2">
      {[
        [page('/features'), t('footer.features')],
        [page('/pricing'), t('footer.pricing')],
        [app('/bazaars'), t('footer.bazaars')],
        [DEMO_URL, t('footer.demo')],
        [page('/contact'), t('footer.contact')],
      ].map(([href, label]) => (
        <a
          key={href}
          href={href}
          className="rounded-xl px-3 py-3 hover:bg-muted hover:text-primary"
        >
          {label}
        </a>
      ))}
    </nav>
  );
  const settings = (
    <div className="flex items-center justify-between gap-3">
      {versions.map(({ locale, href }) => (
        <a
          key={locale}
          href={href}
          hrefLang={locale}
          lang={locale}
          title={LOCALE_NAMES[locale]}
          className="inline-flex h-10 items-center gap-2 rounded-full border bg-background px-3 text-sm font-semibold hover:bg-muted"
        >
          <Globe2 className="size-4" />
          <span className="lg:hidden">{LOCALE_NAMES[locale]}</span>
          <span className="hidden uppercase lg:inline">{locale}</span>
        </a>
      ))}
      <button
        type="button"
        data-theme-toggle
        className="flex h-10 cursor-pointer items-center rounded-full border bg-muted p-1 text-muted-foreground hover:text-foreground"
        title={t('theme.title')}
      >
        <span className="sr-only dark:hidden">
          {t('theme.title')} · {t('theme.dark')}
        </span>
        <span className="sr-only hidden dark:inline">
          {t('theme.title')} · {t('theme.light')}
        </span>
        <Sun className="size-8 rounded-full bg-background p-1.5 text-primary shadow-sm dark:bg-transparent dark:text-muted-foreground dark:shadow-none" />
        <Moon className="size-8 rounded-full p-1.5 dark:bg-background dark:text-primary dark:shadow-sm" />
      </button>
    </div>
  );
  return (
    <header className="sticky top-0 z-50 border-b bg-background">
      <div className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-3 lg:justify-between lg:gap-3 lg:py-4">
        <MarketingLink to={page('/')} className="mr-auto flex items-center gap-1.5 lg:mr-0">
          <BrandMark />
          <span className="font-display text-lg font-extrabold tracking-tight sm:text-2xl">
            Bazar<span className="text-primary dark:text-tag">Pro</span>
          </span>
        </MarketingLink>
        <div className="hidden lg:contents">
          {links}
          {settings}
        </div>
        <MarketingLink
          to={app(START_PATHS.app)}
          className="inline-flex h-10 items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
        >
          {t('landing:openApp')} <ArrowUpRight className="size-4" />
        </MarketingLink>
        <button
          type="button"
          popoverTarget="site-menu"
          aria-label={t('menu.title')}
          className="grid size-10 cursor-pointer place-items-center rounded-full border hover:bg-muted lg:hidden"
        >
          <Menu className="size-5" />
        </button>
        <div
          id="site-menu"
          popover="auto"
          className="fixed inset-auto top-16 right-3 m-0 max-h-[75dvh] w-72 max-w-[calc(100vw-1.5rem)] rounded-2xl border bg-background p-3 text-foreground shadow-xl lg:hidden"
        >
          {links}
          <div className="mt-2 border-t pt-3">{settings}</div>
        </div>
      </div>
    </header>
  );
}
