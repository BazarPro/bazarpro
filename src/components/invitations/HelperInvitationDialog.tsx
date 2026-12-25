import { Banknote, HandHelping, PackageCheck, ShoppingCart, type LucideIcon } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { api } from '../../lib/api/functions';
import { useMutation, useQuery } from '../../lib/api/react';
import type { Id } from '../../lib/api/types';
import { getUserFacingErrorMessage } from '../../lib/errors';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Notice } from '../ui/notice';
import { Skeleton } from '../ui/skeleton';

const TASKS: [key: 'intake' | 'sale' | 'return' | 'payout', icon: LucideIcon][] = [
  ['intake', PackageCheck],
  ['sale', ShoppingCart],
  ['return', HandHelping],
  ['payout', Banknote],
];

/**
 * Accepting an invitation as helper (#471): what helpers do, and nothing of fees or seller
 * numbers. Only a name is asked for, so the team knows who is there.
 */
export function HelperInvitationDialog({
  open,
  onOpenChange,
  eventId,
  eventTitle,
  invitation,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  eventId: Id<'events'>;
  eventTitle: string;
  /** The link of the mail */
  invitation: string;
  onSuccess: () => void;
}) {
  const { t } = useTranslation('events');
  const user = useQuery(api.users.viewer);
  const updateProfile = useMutation(api.users.update);
  const join = useMutation(api.eventSeller.joinEvent);
  const [names, setNames] = useState<{ firstName?: string; lastName?: string }>({});
  const [isJoining, setIsJoining] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Decided once: the fields must not vanish when the saved name arrives before the answer
  const [asksName, setAsksName] = useState<boolean>();
  if (asksName === undefined && user) {
    setAsksName(!user.firstName?.trim() || !user.lastName?.trim());
  }

  const accept = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);
    setIsJoining(true);
    try {
      if (asksName) {
        await updateProfile({
          firstName: (names.firstName ?? user?.firstName ?? '').trim(),
          lastName: (names.lastName ?? user?.lastName ?? '').trim(),
        });
      }
      await join({ eventId, invitation });
      toast.success(t('helping.joined', { event: eventTitle }));
      onSuccess();
      onOpenChange(false);
    } catch (error) {
      setErrorMessage(getUserFacingErrorMessage(error, { fallback: t('helping.failed') }));
    } finally {
      setIsJoining(false);
    }
  };

  const field = (name: 'firstName' | 'lastName', autoComplete: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={`helper-${name}`}>{t(`helping.${name}`)}</Label>
      <Input
        id={`helper-${name}`}
        required
        // Not only blanks
        pattern=".*\S.*"
        autoComplete={autoComplete}
        value={names[name] ?? user?.[name] ?? ''}
        onChange={(event) => setNames((own) => ({ ...own, [name]: event.target.value }))}
      />
    </div>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setErrorMessage(null);
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <form onSubmit={(event) => void accept(event)} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t('helping.title')}</DialogTitle>
            <DialogDescription>{t('helping.text', { event: eventTitle })}</DialogDescription>
          </DialogHeader>
          {errorMessage && <Notice variant="destructive">{errorMessage}</Notice>}
          <ul className="space-y-2.5 rounded-lg border bg-muted/30 p-4 text-sm">
            {TASKS.map(([key, Icon]) => (
              <li key={key} className="flex items-start gap-3">
                <Icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                {t(`helping.tasks.${key}`)}
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">{t('helping.sellLater')}</p>
          {asksName === undefined && <Skeleton className="h-16 w-full" />}
          {asksName && (
            <div className="grid gap-3 sm:grid-cols-2">
              {field('firstName', 'given-name')}
              {field('lastName', 'family-name')}
            </div>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isJoining}
            >
              {t('actions.cancel', { ns: 'common' })}
            </Button>
            <Button
              type="submit"
              loading={isJoining}
              disabled={isJoining || asksName === undefined}
            >
              {t('helping.confirm')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
