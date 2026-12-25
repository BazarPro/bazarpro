import { useTranslation } from 'react-i18next';
import { Notice } from '../ui/notice';

/**
 * Offline in the browser, which keeps nothing (#492): says so where the team works, like the
 * cash desk does. The installed app goes on and sends it later.
 */
export function IntakeOfflineNotice() {
  const { t } = useTranslation('organizer');
  return (
    <Notice
      variant="warning"
      title={t('products.offline.browserTitle')}
      role="status"
      data-testid="intake-offline"
    >
      {t('products.offline.browser')}
    </Notice>
  );
}
