import { Megaphone } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { BroadcastMessage } from '../../components/broadcasts/BroadcastMessage';
import { Button } from '../../components/ui/button';
import { EmptyState } from '../../components/ui/empty-state';
import { PageSkeleton } from '../../components/ui/loading';
import { PageHeader } from '../../components/ui/page-header';
import { dateLocale } from '../../i18n/format';
import { api } from '../../lib/api/functions';
import { useQuery } from '../../lib/api/react';
import { myBazaarPath } from '../../lib/myBazaarPath';
import type { Id } from '../../lib/api/types';

/** A message with files: the mail leads here, after the login if need be. */
export function MessagePage() {
  const { t } = useTranslation();
  const { messageId } = useParams();
  const message = useQuery(api.broadcasts.getMessage, {
    id: messageId as Id<'eventBroadcasts'>,
  });
  if (message === undefined) return <PageSkeleton variant="detail" />;

  if (message === null) {
    return (
      <div className="page-narrow">
        <EmptyState icon={Megaphone} title={t('message.missing')} text={t('message.missingText')}>
          <Button asChild>
            <Link to="/">{t('message.toStart')}</Link>
          </Button>
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="page-narrow space-y-6">
      <PageHeader
        trail={[
          { label: t('menu.myBazaars'), to: '/my-bazaars' },
          { label: message.eventTitle, to: myBazaarPath(message.eventId) },
        ]}
        title={t('message.title')}
        description={message.eventTitle}
      />
      <section className="rounded-xl border bg-card p-5 shadow-xs sm:p-6">
        <BroadcastMessage {...message}>
          {new Date(message.createdAt).toLocaleString(dateLocale(), {
            dateStyle: 'medium',
            timeStyle: 'short',
          })}
        </BroadcastMessage>
      </section>
      <Button asChild variant="outline">
        <Link to={myBazaarPath(message.eventId)}>{t('message.toEvent')}</Link>
      </Button>
    </div>
  );
}
