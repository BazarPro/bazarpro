import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api/functions';
import { useOptionalQuery } from '../../lib/api/react';
import type { Doc } from '../../lib/api/types';
import { BazaarResultCard } from '../events/BazaarSearch';
import { Badge } from '../ui/badge';
import { TeamAnswer } from './MyApplication';
import { STATUS_LOOK } from './applicationStatus';
import { WithdrawButton } from './WithdrawButton';

/**
 * Bazaars the seller applied at and has no place yet (#419), on their overview: apart from
 * the bazaars they sell at, so nobody takes one for the other.
 */
export function MyApplications({ categories }: { categories?: readonly Doc<'categories'>[] }) {
  const { t } = useTranslation('events');
  const applications = useOptionalQuery(api.eventApplications.getMyApplications, {});
  if (!applications?.length) return null;
  return (
    <section aria-labelledby="my-applications-heading" className="space-y-4">
      <h2 id="my-applications-heading" className="text-lg font-semibold">
        {t('application.mine')}{' '}
        <span aria-hidden="true" className="font-normal text-muted-foreground">
          ({applications.length})
        </span>
      </h2>
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {applications.map(({ event, status, answer }) => {
          const { icon: Icon, badge } = STATUS_LOOK[status];
          return (
            <BazaarResultCard
              key={event._id}
              found={{ event }}
              categories={categories}
              from="/"
              badge={
                <Badge variant={badge}>
                  <Icon /> {t(`application.badge.${status}`)}
                </Badge>
              }
              status={
                <div className="text-sm text-muted-foreground">
                  <p>{t(`application.text.${status}`)}</p>
                  <TeamAnswer text={answer} />
                </div>
              }
              actions={status !== 'declined' && <WithdrawButton event={event} className="flex-1" />}
            />
          );
        })}
      </div>
    </section>
  );
}
