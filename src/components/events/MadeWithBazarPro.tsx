import { Trans } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useInstanceConfig } from '../../hooks/useInstanceConfig';
import { useLocalizedPath } from '../../i18n/useLocale';
import { findEventType } from '../../lib/eventTypes';
import { BAZARPRO_URL } from '../../lib/links';
import { BAZAAR_TYPE_PAGES } from '../../shared/localizedRoutes';

/**
 * "Organized with BazarPro" under a public bazaar page, leading to the page for its kind
 * of bazaar (`/kinderbasar`), else to the features. Visitors who organize a bazaar
 * themselves find BazarPro this way; a self-hosted instance links to bazarpro.de.
 */
export function MadeWithBazarPro({ eventType }: { eventType?: string }) {
  const { isSingle } = useInstanceConfig();
  const localized = useLocalizedPath();
  const kind = findEventType(eventType);
  const page = kind ? BAZAAR_TYPE_PAGES[kind.id] : '/features';
  const className = 'font-semibold text-primary underline-offset-4 hover:underline';
  const link = isSingle ? (
    <a href={`${BAZARPRO_URL}${page}`} target="_blank" rel="noopener" className={className} />
  ) : (
    <Link to={localized(page)} className={className} />
  );
  return (
    <p className="text-center text-sm text-pretty text-muted-foreground">
      <Trans i18nKey="footer.madeWith" ns="common" components={{ brand: link }} />
    </p>
  );
}
