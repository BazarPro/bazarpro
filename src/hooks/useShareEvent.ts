import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { getSiteUrl } from '../lib/seo';

/** Shares the public page of a bazaar; where the device cannot, the link is copied. */
export function useShareEvent(eventId: string, title: string) {
  const { t } = useTranslation('common');
  const url = `${getSiteUrl()}/public-events/${eventId}`;
  return async () => {
    if (!navigator.share) {
      try {
        await navigator.clipboard.writeText(url);
        toast.success(t('linkCopied'));
      } catch {
        toast.error(url);
      }
      return;
    }
    try {
      await navigator.share({ title, url });
    } catch {
      // Closed the share sheet
    }
  };
}
