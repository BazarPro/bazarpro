import { Notice } from '../../../../components/ui/notice';
import { ConfirmDialog } from '../../../../components/ui/confirm-dialog';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '../../../../lib/api/react';
import { api } from '../../../../lib/api/functions';
import type { Id } from '../../../../lib/api/types';
import { Button } from '../../../../components/ui/button';
import type { ReactNode } from 'react';
import { Edit, Trash2, Lock, Percent, Store } from 'lucide-react';
import { getDiscountButtonState } from '../../../../lib/discountRules';
import type { DiscountRules, ProductEventStatus } from '../../../../lib/api/types';
import { ItemStatusBadge } from '../../../../components/products/ItemStatusBadge';
import { ProductRolePanel } from './ProductRolePanel';
import { useTranslation } from 'react-i18next';

interface PublicProductOwnerActionsProps {
  productId: Id<'products'>;
  onDelete: () => void;
  onUpdateDiscount?: () => void;
  isOngoingEvent?: boolean;
  isAvailable?: boolean;
  discountRules?: DiscountRules;
  sold?: boolean;
  /** The item at its bazaars, the one that matters now first */
  statuses?: ProductEventStatus[];
  /** Further seller tools, e.g. open price offers */
  children?: ReactNode;
}

export function PublicProductOwnerActions({
  productId,
  onDelete,
  onUpdateDiscount,
  isOngoingEvent = false,
  isAvailable = false,
  discountRules,
  sold = false,
  statuses = [],
  children,
}: PublicProductOwnerActionsProps) {
  const { t } = useTranslation('product');
  const navigate = useNavigate();

  const isLocked = useQuery(api.eventProducts.isProductLockedForSeller, { productId });

  const gone = sold || statuses.some(({ status }) => status === 'donated');
  // Those still to come; once all are over, where the last one left it
  const current = statuses.filter(({ endDate }) => endDate >= Date.now());
  const shown = current.length > 0 ? current : statuses.slice(0, 1);
  const canEdit = !gone;
  const canDelete = !isLocked;
  const discountButton = getDiscountButtonState(discountRules);

  return (
    <ProductRolePanel icon={Store} title={t('owner.title')} testId="seller-panel">
      {shown.length > 0 && (
        <ul aria-label={t('owner.status')} className="space-y-2 text-sm">
          {shown.map(({ eventId, eventTitle, status }) => (
            <li key={eventId} className="flex items-center justify-between gap-3">
              <span className="min-w-0 text-muted-foreground [overflow-wrap:anywhere]">
                {eventTitle}
              </span>
              <ItemStatusBadge status={status} className="shrink-0" />
            </li>
          ))}
        </ul>
      )}
      {(gone || isLocked) && (
        <Notice icon={Lock}>{t(gone ? 'owner.goneHint' : 'owner.lockedHint')}</Notice>
      )}

      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3">
          <Button
            variant="outline"
            className="w-full gap-2"
            onClick={() => navigate(`/products/edit/${productId}`)}
            disabled={!canEdit}
          >
            <Edit className="h-4 w-4" />
            {t('owner.edit')}
          </Button>

          <ConfirmDialog
            trigger={
              <Button variant="danger" className="w-full gap-2" disabled={!canDelete}>
                <Trash2 className="h-4 w-4" />
                {t('owner.delete')}
              </Button>
            }
            title={t('owner.confirmTitle')}
            description={t('owner.confirmDelete')}
            confirmLabel={t('owner.delete')}
            onConfirm={onDelete}
            destructive
          />
        </div>

        {isOngoingEvent && isAvailable && onUpdateDiscount && discountButton.visible && (
          <Button
            variant="secondary"
            className="w-full gap-2"
            onClick={onUpdateDiscount}
            disabled={discountButton.disabled}
          >
            <Percent className="h-4 w-4" />
            {discountButton.disabled ? discountButton.label : t('owner.adjustDiscount')}
          </Button>
        )}
      </div>

      {children}
    </ProductRolePanel>
  );
}
