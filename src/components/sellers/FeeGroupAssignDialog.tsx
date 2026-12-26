import { useMemo, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api/functions';
import { useMutation, useQueryResult } from '../../lib/api/react';
import type { FeeGroupAssignmentResult, Id, VendorWithCalculations } from '../../lib/api/types';
import { getUserFacingErrorMessage } from '../../lib/errors';
import type { FeeGroup } from '../../shared/feeGroups';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Label } from '../ui/label';
import { NativeSelect } from '../ui/native-select';
import { Notice } from '../ui/notice';
import { Skeleton } from '../ui/skeleton';

/** "No group" in the select; no id of a group has a space */
const NONE = 'no group';

type Reason = FeeGroupAssignmentResult['skipped'][number]['reason'];
const REASONS: Reason[] = ['paidOut', 'proofPending', 'unchanged', 'notSeller'];

/**
 * Puts several sellers in a fee group at once (#443). The backend says before what would
 * change and who is left out why, with the same rules as for a single seller; the same shows
 * afterwards with what really happened.
 */
export function FeeGroupAssignDialog({
  eventId,
  sellerIds,
  vendors,
  groups: all,
  commission,
  open,
  onOpenChange,
  onDone,
}: {
  eventId: Id<'events'>;
  sellerIds: Id<'users'>[];
  vendors: VendorWithCalculations[];
  groups: FeeGroup[];
  /** The bazaar's own, for sellers without a group */
  commission: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** After something changed and the dialog is closed */
  onDone: () => void;
}) {
  const { t } = useTranslation('organizer');
  const assign = useMutation(api.feeGroups.assignFeeGroupToSellers);
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<FeeGroupAssignmentResult>();
  // Finished shifts earn their lower fees, nobody is put into them
  const groups = all.filter((group) => group.assignment !== 'shifts');
  const groupId = choice === NONE ? null : choice;
  const preview = useQueryResult(
    api.feeGroups.previewAssignment,
    open && choice && !result && !busy ? { eventId, sellerIds, groupId } : 'skip'
  );
  const changes = preview.value?.changed.length ?? 0;

  const close = () => {
    if (busy) return;
    onOpenChange(false);
    setChoice('');
    setResult(undefined);
    if (result?.changed.length) onDone();
  };

  const confirm = async () => {
    const shown = preview.value;
    if (!shown) return;
    setBusy(true);
    try {
      // Only whom the preview names: nobody changes who was left out a moment ago
      const done = await assign({
        eventId,
        sellerIds: shown.changed.map((entry) => entry.sellerId),
        groupId,
      });
      setResult({ changed: done.changed, skipped: [...done.skipped, ...shown.skipped] });
    } catch (error) {
      toast.error(getUserFacingErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('feeGroupAssign.title')}</DialogTitle>
          <DialogDescription>
            {t('feeGroupAssign.people', { count: sellerIds.length })}
          </DialogDescription>
        </DialogHeader>

        {result ? (
          <div className="space-y-4" role="status">
            <Notice
              variant={result.changed.length > 0 ? 'success' : 'default'}
              title={
                result.changed.length > 0
                  ? t('feeGroupAssign.done', { count: result.changed.length })
                  : t('feeGroupAssign.doneNone')
              }
            />
            <Assignment
              result={result}
              vendors={vendors}
              toNone={groupId === null}
              skippedTitle={(count) => t('feeGroupAssign.skipped', { count })}
            />
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="assign-fee-group">{t('feeGroupAssign.group')}</Label>
              <NativeSelect
                id="assign-fee-group"
                value={choice}
                disabled={busy}
                onChange={(event) => setChoice(event.target.value)}
              >
                <option value="" disabled>
                  {t('feeGroupAssign.choose')}
                </option>
                {groups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {t('feeGroupAssign.option', { group: group.label, percent: group.commission })}
                  </option>
                ))}
                <option value={NONE}>
                  {t('feeGroupAssign.optionNone', { percent: commission })}
                </option>
              </NativeSelect>
            </div>
            {preview.failed && <Notice variant="destructive">{t('feeGroupAssign.failed')}</Notice>}
            {choice && !preview.failed && !preview.value && (
              <Skeleton className="h-24 w-full" aria-label={t('feeGroupAssign.loading')} />
            )}
            {preview.value && (
              <div className="space-y-3" role="status">
                <p className="text-sm font-medium">
                  {changes > 0
                    ? t('feeGroupAssign.willChange', { count: changes })
                    : t('feeGroupAssign.willChangeNone')}
                </p>
                <Assignment
                  result={preview.value}
                  vendors={vendors}
                  toNone={groupId === null}
                  skippedTitle={(count) => t('feeGroupAssign.stay', { count })}
                />
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          {result ? (
            <Button onClick={close}>{t('feeGroupAssign.close')}</Button>
          ) : (
            <>
              <Button variant="outline" disabled={busy} onClick={close}>
                {t('feeGroupAssign.cancel')}
              </Button>
              <Button
                loading={busy}
                disabled={busy || changes === 0}
                onClick={() => void confirm()}
              >
                {changes > 0
                  ? t('feeGroupAssign.confirm', { count: changes })
                  : t('feeGroupAssign.title')}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Whom it changes, then whom it leaves out, by reason */
function Assignment({
  result,
  vendors,
  toNone,
  skippedTitle,
}: {
  result: FeeGroupAssignmentResult;
  vendors: VendorWithCalculations[];
  toNone: boolean;
  skippedTitle: (count: number) => string;
}) {
  const { t } = useTranslation('organizer');
  const names = useMemo(
    () => new Map(vendors.map((vendor) => [vendor._id, vendor.name ?? '–'])),
    [vendors]
  );
  const namesOf = (entries: { sellerId: Id<'users'> }[]) =>
    entries
      .map((entry) => names.get(entry.sellerId) ?? '–')
      .sort((a, b) => a.localeCompare(b))
      .join(', ');
  const cheaper = [...new Set(result.changed.flatMap((entry) => entry.applies ?? []))];
  const reasons = REASONS.map((reason) => ({
    reason,
    entries: result.skipped.filter((entry) => entry.reason === reason),
  })).filter(({ entries }) => entries.length > 0);
  if (result.changed.length + result.skipped.length === 0) return null;
  return (
    <div className="max-h-[40vh] space-y-3 overflow-y-auto rounded-md border px-3 py-2.5 text-sm">
      {result.changed.length > 0 && (
        <p className="[overflow-wrap:anywhere]">{namesOf(result.changed)}</p>
      )}
      {cheaper.map((group) => (
        <Names key={group} title={t('feeGroupAssign.applies', { group })}>
          {namesOf(result.changed.filter((entry) => entry.applies === group))}
        </Names>
      ))}
      {reasons.length > 0 && (
        <div className={result.changed.length > 0 ? 'space-y-2 border-t pt-2.5' : 'space-y-2'}>
          <p className="font-medium">{skippedTitle(result.skipped.length)}</p>
          {reasons.map(({ reason, entries }) => (
            <Names
              key={reason}
              title={t(
                `feeGroupAssign.reason.${reason === 'unchanged' && toNone ? 'unchangedNone' : reason}`
              )}
            >
              {namesOf(entries)}
            </Names>
          ))}
        </div>
      )}
    </div>
  );
}

function Names({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{title}</p>
      <p className="[overflow-wrap:anywhere]">{children}</p>
    </div>
  );
}
