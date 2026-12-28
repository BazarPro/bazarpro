import { List, ScanLine, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { helpsOnly } from '../../../../components/helpers/volunteerNames';
import { IntakeOfflineNotice } from '../../../../components/scanner/IntakeOfflineNotice';
import { TeamScanner } from '../../../../components/scanner/LazyTeamScanner';
import { Button } from '../../../../components/ui/button';
import { PageSkeleton } from '../../../../components/ui/loading';
import { PageBand } from '../../../../components/ui/page-band';
import { WalkInSellerDialog } from '../../../../components/walkIn/WalkInSellerDialog';
import type { Id, VendorWithCalculations } from '../../../../lib/api/types';
import { sellerPath } from '../../../../lib/sellerPath';
import { formatPrice } from '../../../../lib/utils';
import { SellerQueue, type QueueRow } from './components/SellerQueue';
import { useEventMoment } from '../../../../hooks/useEventMoment';
import { useInventory } from './components/useInventory';
import { useDeskScanner } from './useDeskScanner';

/** The desk where sellers hand in their items: who is still to come, and who is done */
export function IntakePage() {
  const { t } = useTranslation('organizer');
  const { t: tErrors } = useTranslation('errors');
  const eventId = useParams().eventId as Id<'events'>;
  const navigate = useNavigate();
  const inventory = useInventory(eventId);
  const { access, event, products, vendors, now, intake, disconnected } = inventory;
  const scanner = useDeskScanner();
  // Somebody without an account at the table; with the name searched for
  const [newName, setNewName] = useState<string>();
  const moment = useEventMoment(event ?? { startDate: 0, endDate: 0 }, now);

  if (access.isLoading) return <PageSkeleton variant="list" />;
  if (!access.canManage) return <div className="p-8 text-center">{t('sellers.noAccess')}</div>;
  if (!access.can('intake')) {
    return <div className="p-8 text-center">{tErrors('helper.intake')}</div>;
  }
  if (!event || !products || !vendors) return <PageSkeleton variant="list" />;

  const over = event.endDate < now;
  const missing = products.filter((item) => item.status === 'announced').length;
  const total = products.filter((item) => item.status !== 'rejected').length;
  const accepted = total - missing;

  const sellers = vendors.filter((vendor) => !helpsOnly(vendor) && !vendor.excluded);
  const isOpen = (vendor: VendorWithCalculations) =>
    !vendor.paid && ((vendor.itemsAnnounced ?? 0) > 0 || (vendor.prepaidFeeDue ?? 0) > 0.005);
  const row = (vendor: VendorWithCalculations): QueueRow => {
    const [left, taken] = [vendor.itemsAnnounced ?? 0, vendor.itemsAccepted ?? 0];
    const fee = vendor.prepaidFeeDue ?? 0;
    return {
      vendor,
      text:
        left > 0 && taken > 0
          ? t('intakePage.partly', { count: taken, total: taken + left })
          : left > 0
            ? t('intakePage.announced', { count: left })
            : fee > 0.005
              ? t('sellerDetails.step.fee', { amount: formatPrice(fee) })
              : t('intakePage.taken', { count: taken }),
      trailing: left > 0 && taken > 0 && (
        <span className="text-sm font-semibold">{t('intakePage.missing', { count: left })}</span>
      ),
    };
  };
  // Who is just being served first: something is there already, the latest on top
  const latest = (a: VendorWithCalculations, b: VendorWithCalculations) =>
    (b.acceptedAt ?? 0) - (a.acceptedAt ?? 0) ||
    (a.sellerNumber ?? Infinity) - (b.sellerNumber ?? Infinity) ||
    0;
  const open = sellers.filter(isOpen).sort(latest);
  const done = sellers
    .filter((vendor) => !isOpen(vendor) && (vendor.itemsAccepted ?? 0) > 0)
    .sort(latest);

  return (
    <div className="page-wide space-y-8 pb-10">
      {intake.blocked && <IntakeOfflineNotice />}
      <PageBand
        data-testid="intake-band"
        eyebrow={`${t('intakePage.title')} · ${moment}`}
        title={
          total === 0
            ? t('intakePage.none')
            : missing > 0
              ? t('band.intakeMissing', { count: missing })
              : t('band.saleAhead')
        }
        text={total > 0 && t('band.intakeText', { count: accepted, total })}
        actions={
          <>
            <Button size="lg" onClick={() => scanner.setOpen(true)}>
              <ScanLine /> {t('band.scan')}
            </Button>
            {!over && (
              <Button
                variant="band"
                size="lg"
                disabled={disconnected}
                onClick={() => setNewName('')}
              >
                <UserPlus /> {t('sellers.walkIn')}
              </Button>
            )}
          </>
        }
      />
      <SellerQueue
        eventId={eventId}
        view="intake"
        open={open.map(row)}
        done={done.map(row)}
        openTitle={t('queue.open')}
        doneTitle={t('queue.done')}
        openEmpty={t(done.length > 0 ? 'intakePage.allDone' : 'intakePage.nobodyYet')}
        onCreate={over || disconnected ? undefined : setNewName}
      />
      <Button asChild variant="outline">
        <Link to={`/events/view/${eventId}/products`}>
          <List /> {t('intakePage.allItems')}
        </Link>
      </Button>

      <TeamScanner
        eventId={eventId}
        open={scanner.open}
        onOpenChange={scanner.setOpen}
        sellerView="intake"
      />
      <WalkInSellerDialog
        eventId={eventId}
        vendors={vendors}
        initialName={newName}
        open={newName !== undefined}
        onOpenChange={(next) => !next && setNewName(undefined)}
        // They stand at the table with their items: straight to the first one
        onCreated={(id) =>
          navigate(sellerPath(eventId, id, 'intake'), { state: { addItem: true } })
        }
        onOpenSeller={(id) => navigate(sellerPath(eventId, id, 'intake'))}
      />
    </div>
  );
}
