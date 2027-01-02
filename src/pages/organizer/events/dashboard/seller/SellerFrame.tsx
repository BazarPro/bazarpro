import { Mail, MapPin, Phone } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Crumb } from '../../../../../components/navigation/Breadcrumbs';
import { ExcludedBadge } from '../../../../../components/participation/ExcludedBadge';
import { IntakeOfflineNotice } from '../../../../../components/scanner/IntakeOfflineNotice';
import { FeeGroupBadge } from '../../../../../components/sellers/FeeGroupBadge';
import { SortMarkBadge } from '../../../../../components/sellers/SortMarkBadge';
import { PageSkeleton } from '../../../../../components/ui/loading';
import { Notice } from '../../../../../components/ui/notice';
import { PageHeader } from '../../../../../components/ui/page-header';
import { WalkInBadge } from '../../../../../components/walkIn/WalkInBadge';
import { countryName } from '../../../../../i18n/countries';
import type { VendorWithCalculations } from '../../../../../lib/api/types';
import { OfflineQueueRefused } from '../components/OfflineQueueRefused';
import type { SellerAtDesk } from './useSeller';

/** The number of the seller, big: it is on the baskets and what everybody calls out */
export function SellerNumberBox({ vendor }: { vendor: VendorWithCalculations }) {
  const { t } = useTranslation('common');
  if (vendor.sellerNumber === undefined) return null;
  return (
    <span
      className="flex h-14 min-w-14 shrink-0 items-center justify-center rounded-xl bg-primary px-3 font-display text-2xl font-extrabold tabular-nums text-primary-foreground sm:h-16 sm:min-w-16 sm:text-3xl"
      title={t('sellerNumber')}
    >
      <span className="sr-only">{t('sellerNumber')} </span>
      <span>{vendor.sellerNumber}</span>
    </span>
  );
}

/**
 * Around the three pages of one seller (overview, taking in, settling): who it is on top, and
 * what stands in the way on all of them.
 */
export function SellerFrame({
  seller,
  trail,
  actions,
  contact = false,
  children,
}: {
  seller: SellerAtDesk;
  trail: Crumb[];
  actions?: ReactNode;
  /** With phone, mail and address, for whoever may see them */
  contact?: boolean;
  /** Only once the seller is there */
  children: (vendor: VendorWithCalculations) => ReactNode;
}) {
  const { t } = useTranslation('organizer');
  const { inventory, vendor, isLoading } = seller;
  const { intake, access } = inventory;
  if (isLoading) return <PageSkeleton variant="list" />;
  if (!access.canManage) return <div className="p-8 text-center">{t('sellers.noAccess')}</div>;
  if (!vendor) {
    return (
      <div className="page-wide space-y-6">
        <PageHeader title={t('sellerDetails.unknown')} trail={trail} />
        <Notice>{t('sellerDetails.unknownText')}</Notice>
      </div>
    );
  }
  return (
    <div className="page-wide space-y-6 pb-10">
      {intake.refusedWith && intake.pending > 0 && (
        <OfflineQueueRefused
          message={intake.refusedWith}
          pending={t('products.offline.pending', { count: intake.pending })}
          retry={intake.retry}
          discard={intake.discard}
        />
      )}
      {intake.blocked && <IntakeOfflineNotice />}
      <PageHeader
        trail={trail}
        current={vendor.name ?? '-'}
        title={
          <span className="flex items-center gap-3 sm:gap-4">
            <SellerNumberBox vendor={vendor} />
            <span className="min-w-0 font-extrabold [overflow-wrap:anywhere]">{vendor.name}</span>
          </span>
        }
        description={
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 empty:hidden">
              {vendor.sortCode !== undefined && (
                <SortMarkBadge code={vendor.sortCode} className="h-9" />
              )}
              {vendor.managedByEventId && <WalkInBadge />}
              {vendor.excluded && <ExcludedBadge exclusion={vendor.excluded} />}
              <FeeGroupBadge group={vendor.feeGroup} />
            </div>
            {contact && access.can('sellerData') && <Contact vendor={vendor} />}
          </div>
        }
        actions={actions && <div className="flex items-center gap-2 self-start">{actions}</div>}
      />
      {children(vendor)}
    </div>
  );
}

function Contact({ vendor }: { vendor: VendorWithCalculations }) {
  const mail = vendor.email ?? vendor.contactEmail;
  const place = [vendor.zipCode, vendor.city].filter(Boolean).join(' ');
  const address = [vendor.street, place, place && vendor.country && countryName(vendor.country)]
    .filter(Boolean)
    .join(', ');
  if (!mail && !vendor.phone && !address) return null;
  const link = 'inline-flex min-w-0 items-center gap-1.5 hover:text-foreground hover:underline';
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {vendor.phone && (
        <a href={`tel:${vendor.phone}`} className={link}>
          <Phone aria-hidden className="size-3.5 shrink-0" /> {vendor.phone}
        </a>
      )}
      {mail && (
        <a href={`mailto:${mail}`} className={link}>
          <Mail aria-hidden className="size-3.5 shrink-0" />
          <span className="min-w-0 break-all">{mail}</span>
        </a>
      )}
      {address && (
        <address className="flex min-w-0 items-start gap-1.5 not-italic">
          <MapPin aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{address}</span>
        </address>
      )}
    </div>
  );
}
