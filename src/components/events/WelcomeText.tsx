import { Hand } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Notice } from '../ui/notice';

/**
 * What the organizer tells everyone who is in (#447), as typed: after joining, on the page
 * of the bazaar and, as a preview, in its settings.
 */
export function WelcomeText({ text, className }: { text: string; className?: string }) {
  const { t } = useTranslation('events');
  return (
    <Notice icon={Hand} title={t('welcome.title')} className={className} data-testid="welcome-text">
      <p className="whitespace-pre-line break-words text-foreground">{text.trim()}</p>
    </Notice>
  );
}
