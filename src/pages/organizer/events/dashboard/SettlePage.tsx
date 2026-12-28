import { Banknote, Landmark, ScanLine } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { helpsOnly } from '../../../../components/helpers/volunteerNames';
import { TeamScanner } from '../../../../components/scanner/LazyTeamScanner';
import { Button } from '../../../../components/ui/button';
import { LinkList, LinkRow } from '../../../../components/ui/link-list';
import { PageSkeleton } from '../../../../components/ui/loading';
import { Notice } from '../../../../components/ui/notice';
import { PageBand } from '../../../../components/ui/page-band';
import type { Id, VendorWithCalculations } from '../../../../lib/api/types';
import { pendingChangesPath, usePendingChanges } from '../../../../lib/pendingChanges';
import { sellerPath } from '../../../../lib/sellerPath';
import { goesByTransfer, sellerWork, workTimes } from '../../../../lib/sellerWork';
import { formatPrice } from '../../../../lib/utils';
import { useEventMoment } from '../../../../hooks/useEventMoment';
import { SellerQueue, type QueueRow } from './components/SellerQueue';
import { useInventory } from './components/useInventory';
import { useDeskScanner } from './useDeskScanner';

/** The desk where sellers get their money and what did not sell */
export function SettlePage() {
  const { t } = useTranslation('organizer');
  const { t: tErrors } = useTranslation('errors');
  const eventId = useParams().eventId as Id<'events'>;
  const navigate = useNavigate();
  const { access, event, vendors, now } = useInventory(eventId);
  const { sales: waiting } = usePendingChanges(eventId);
  const scanner = useDeskScanner();
  const moment = useEventMoment(event ?? { startDate: 0, endDate: 0 }, now);

  if (access.isLoading) return <PageSkeleton variant="list" />;
  if (!access.canManage) return <div className="p-8 text-center">{t('sellers.noAccess')}</div>;
  if (!access.can('payout')) {
    return <div className="p-8 text-center">{tErrors('helper.payout')}</div>;
  }
  if (!event || !vendors) return <PageSkeleton variant="list" />;

  const times = workTimes(event.endDate, now);
  const sellers = vendors.filter((vendor) => !helpsOnly(vendor));
  const byBank = sellers.filter(goesByTransfer).length;
  const row = (vendor: VendorWithCalculations): QueueRow => {
    const { giveBack, money } = sellerWork(vendor, times);
    // Until the end they may still be sold, so nothing is to be given back yet
    const unsold = times.over ? 0 : (vendor.itemsLeft ?? 0);
    const parts = [
      vendor.paid && t(vendor.paidByTransfer ? 'settlePage.transferred' : 'settlePage.settled'),
      (money?.kind === 'transfer' || money?.kind === 'onTheWay') && t('settle.goesToAccount'),
      money?.kind === 'collect' && t('settlePage.pays'),
      giveBack > 0 && t('settlePage.giveBack', { count: giveBack }),
      unsold > 0 && t('settlePage.unsold', { count: unsold }),
    ].filter(Boolean);
    return {
      vendor,
      text: parts.join(' · ') || t('settlePage.onlyMoney'),
      trailing: !vendor.amountsHidden && Math.abs(vendor.payout) > 0.005 && (
        <span className="font-semibold">{formatPrice(vendor.payout)} €</span>
      ),
    };
  };
  const isOpen = (vendor: VendorWithCalculations) => {
    const { giveBack, money } = sellerWork(vendor, times);
    return giveBack > 0 || !!money;
  };
  const byNumber = (a: VendorWithCalculations, b: VendorWithCalculations) =>
    (a.sellerNumber ?? Infinity) - (b.sellerNumber ?? Infinity) || 0;
  const open = sellers.filter(isOpen).sort(byNumber).map(row);
  const done = sellers
    .filter((vendor) => vendor.paid && !isOpen(vendor))
    .sort((a, b) => (b.settledAt ?? 0) - (a.settledAt ?? 0) || byNumber(a, b))
    .map(row);

  return (
    <div className="page-wide space-y-8 pb-10">
      <PageBand
        data-testid="settle-band"
        eyebrow={`${t('settlePage.title')} · ${moment}`}
        title={
          open.length > 0
            ? t('band.settle', { count: open.length })
            : t(done.length > 0 ? 'band.done' : 'cash.noneToSettle')
        }
        text={
          !times.over
            ? t('settlePage.early')
            : open.length > 0
              ? t('band.settleText')
              : done.length > 0 && t('settlePage.allDone')
        }
        actions={
          <Button size="lg" onClick={() => scanner.setOpen(true)}>
            <ScanLine /> {t('settlePage.scan')}
          </Button>
        }
      />
      {waiting.length > 0 && (
        <Notice
          variant="warning"
          action={
            <Button asChild size="sm" variant="outline">
              <Link to={pendingChangesPath(eventId)}>{t('cash.showWaiting')}</Link>
            </Button>
          }
        >
          {t('cash.waitingFirst')}
        </Notice>
      )}
      <SellerQueue
        eventId={eventId}
        view="settlement"
        open={open}
        done={done}
        openTitle={t('queue.open')}
        doneTitle={t('queue.done')}
        openEmpty={t(done.length > 0 ? 'settlePage.allDone' : 'cash.noneToSettle')}
      />
      <LinkList className="sm:max-w-md">
        {access.can('cashSummary') && (
          <LinkRow
            icon={Banknote}
            title={t('cash.title')}
            text={t('settlePage.toCash')}
            to={`/events/view/${eventId}/cash`}
          />
        )}
        {byBank > 0 && (
          <LinkRow
            icon={Landmark}
            title={t('transfers.title')}
            text={t('settlePage.toTransfers', { count: byBank })}
            to={`/events/view/${eventId}/transfers`}
          />
        )}
      </LinkList>
      <TeamScanner
        eventId={eventId}
        open={scanner.open}
        onOpenChange={scanner.setOpen}
        onSeller={(id) => navigate(sellerPath(eventId, id, 'settlement'))}
      />
    </div>
  );
}
