import { Eye, Share2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { getSiteUrl } from '../../lib/seo';
import { Button } from '../ui/button';

/**
 * The public page of a bazaar for its organizer: open it or share its link. The QR code and
 * everything else to print is on the page for advertising.
 */
export function EventShareActions({ eventId, title }: { eventId: string; title: string }) {
  const { t } = useTranslation('organizer');
  const navigate = useNavigate();
  const location = useLocation();
  const url = `${getSiteUrl()}/public-events/${eventId}`;

  const share = async () => {
    if (!navigator.share) {
      try {
        await navigator.clipboard.writeText(url);
        toast.success(t('linkCopied', { ns: 'common' }));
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

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2">
      <Button
        variant="outline"
        size="sm"
        onClick={() =>
          navigate(`/public-events/${eventId}`, {
            state: { from: `${location.pathname}${location.search}` },
          })
        }
        aria-label={t('dashboard.publicView')}
      >
        <Eye className="size-4" />
        <span>{t('dashboard.publicView')}</span>
      </Button>
      <Button variant="outline" size="sm" onClick={() => void share()}>
        <Share2 className="size-4" />
        <span>{t('share', { ns: 'common' })}</span>
      </Button>
    </div>
  );
}
