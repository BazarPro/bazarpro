import { FeaturesContent } from '@app/pages/public/company/FeaturesPage';
import type { Locale } from '@app/shared/constants';
import { SiteRoot } from '../SiteRoot';

/** `/features`: the page of the app, without its head and footer. */
export function Features({ locale }: { locale: Locale }) {
  return (
    <SiteRoot locale={locale}>
      <FeaturesContent />
    </SiteRoot>
  );
}
