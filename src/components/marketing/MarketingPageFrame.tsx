import { useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { marketingHead, type MarketingPage } from '../../pages/public/marketingHeads';
import { Footer } from '../layout/Footer';
import { Seo } from '../seo/Seo';

interface MarketingPageFrameProps {
  page: MarketingPage;
  /** The page's wrapper, as each page had it */
  className?: string;
  children: ReactNode;
}

/**
 * What a marketing page has around its content in the app: head and footer. The marketing
 * site (apps/site) renders the same content in a frame of its own (layouts/Base.astro).
 */
export function MarketingPageFrame({
  page,
  className = 'flex min-h-screen flex-col overflow-x-clip bg-background',
  children,
}: MarketingPageFrameProps) {
  const { i18n } = useTranslation();
  const language = i18n.language;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the texts follow the language
  const head = useMemo(() => marketingHead(page, { i18n }), [page, i18n, language]);

  return (
    <div className={className}>
      <Seo
        title={head.title}
        description={head.description}
        canonical={page}
        jsonLd={head.jsonLd}
      />
      {children}
      <Footer />
    </div>
  );
}
