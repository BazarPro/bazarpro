import { Notice } from '../../../../components/ui/notice';
import { Button } from '../../../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../components/ui/dialog';
import { MyProductSelectEvents } from './MyProductSelectEvents';
import { useTranslation } from 'react-i18next';

/**
 * Modal to assign multiple selected products to one or more events at once. Uses ProductEvents for event selection.
 */
interface BulkEventAssignmentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedCount: number;
  selectedEventIds: string[];
  onSelectedEventsChange: (eventIds: string[]) => void;
  onSave: () => Promise<void>;
  isSubmitting: boolean;
  /** Categories of the selected items that are new at the bazaar, for its item limits */
  newCategoriesAt?: (eventId: string) => string[];
}

export function BulkEventAssignmentDialog({
  open,
  onOpenChange,
  selectedCount,
  selectedEventIds,
  onSelectedEventsChange,
  onSave,
  isSubmitting,
  newCategoriesAt,
}: BulkEventAssignmentDialogProps) {
  const { t } = useTranslation('seller');
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{t('bulkEvents.title', { count: selectedCount })}</DialogTitle>
        </DialogHeader>
        <div className="py-3 space-y-4">
          <MyProductSelectEvents
            selectedEvents={selectedEventIds}
            onEventsChange={onSelectedEventsChange}
            hideDisclaimer={true}
            newCategoriesAt={newCategoriesAt}
            description={t('bulkEvents.choose', { count: selectedCount })}
          />
          <Notice variant="warning">{t('bulkEvents.warning')}</Notice>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('actions.cancel', { ns: 'common' })}
          </Button>
          <Button onClick={onSave} disabled={isSubmitting}>
            {isSubmitting
              ? t('actions.saving', { ns: 'common' })
              : t('actions.save', { ns: 'common' })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
