import { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthState, useOptionalQuery, useQuery } from '../../lib/api/react';
import { api } from '../../lib/api/functions';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '../ui/dialog';
import { Button } from '../ui/button';
import { WelcomeText } from './WelcomeText';
import {
  Package,
  PackagePlus,
  PlusCircle,
  CheckCircle2,
  Clock,
  Printer,
  ScanLine,
} from 'lucide-react';
import type { Id } from '../../lib/api/types';
import { getItemRegistrationState } from '../../shared/eventFeatures';
import { setParticipantOnboardingPending } from '../../lib/onboardingTrigger';
import { Trans, useTranslation } from 'react-i18next';
import { describeSellerSchedule } from '../../lib/sellerFees';
import { itemRegistrationText } from '../participation/itemRegistrationText';

interface PostRegistrationSuccessDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  eventTitle: string;
  eventId: Id<'events'>;
}

export function PostRegistrationSuccessDialog({
  open,
  onOpenChange,
  eventTitle,
  eventId,
}: PostRegistrationSuccessDialogProps) {
  const { t } = useTranslation('events');
  const navigate = useNavigate();
  const actionRef = useRef<'createNew' | 'addExisting' | 'takeAlong' | null>(null);
  const { isAuthenticated } = useAuthState();
  const products = useQuery(api.products.getMyProducts, isAuthenticated ? {} : 'skip');

  const event = useQuery(api.events.getEvent, { id: eventId });

  const welcome = useOptionalQuery(api.eventSeller.getWelcome, { eventId });

  const hasProducts = products && products.length > 0;
  // Brought to a bazaar before: their labels are there already
  const hasUnsold = products?.some((product) => !product.sold && product.labelPrintedAt);
  // Joined after the deadline for items (#331): nothing to add any more
  const itemsClosed = !!event && !getItemRegistrationState(event, Date.now()).open;

  const schedule = event ? describeSellerSchedule(event).rows : [];
  // What comes next, with the times: otherwise only the mail says it
  const ahead = event && [
    ...(itemsClosed ? [] : [{ icon: PackagePlus, text: itemRegistrationText(event, Date.now()) }]),
    { icon: Printer, text: t('registered.stepLabels') },
    ...schedule.map((row) => ({ icon: Clock, text: `${row.label}: ${row.value}` })),
  ];

  const handleAddExisting = () => {
    actionRef.current = 'addExisting';
    setParticipantOnboardingPending();
    onOpenChange(false);
    navigate('/my-products', { state: { eventSelectEventId: eventId } });
  };

  const handleTakeAlong = () => {
    actionRef.current = 'takeAlong';
    onOpenChange(false);
    navigate(`/my-products/take-along?event=${eventId}`);
  };

  const handleCreateNew = () => {
    actionRef.current = 'createNew';
    onOpenChange(false);
    navigate('/products/new', { state: { initialEventId: eventId } });
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      actionRef.current = null;
      onOpenChange(true);
      return;
    }

    onOpenChange(false);

    if (itemsClosed) return;
    if (actionRef.current === 'createNew') {
      return;
    }
    if (actionRef.current === 'addExisting' || actionRef.current === 'takeAlong') {
      return;
    }

    // User dismissed the post-registration wizard (X / outside click / escape / "Vorerst nicht").
    // In this case we trigger onboarding immediately on the participant dashboard.
    setParticipantOnboardingPending();
    navigate('/my-products', { state: { eventSelectEventId: eventId } });
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="mx-auto w-12 h-12 bg-success-soft rounded-full flex items-center justify-center mb-4">
            <CheckCircle2 className="h-8 w-8 text-success-soft-foreground" />
          </div>
          <DialogTitle className="text-center text-2xl">{t('registered.title')}</DialogTitle>
          <DialogDescription className="text-center">
            <Trans
              i18nKey={itemsClosed ? 'registered.textItemsClosed' : 'registered.text'}
              ns="events"
              values={{ event: eventTitle }}
              components={{ strong: <strong /> }}
            />
          </DialogDescription>
        </DialogHeader>

        {welcome && <WelcomeText text={welcome} />}

        {ahead && (
          <ol aria-label={t('registered.ahead')} className="space-y-2 rounded-xl border px-4 py-3">
            {ahead.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-start gap-2.5 text-sm">
                <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
                <span className="min-w-0 [overflow-wrap:anywhere]">{text}</span>
              </li>
            ))}
          </ol>
        )}

        {!itemsClosed && (
          <div className="grid gap-3">
            {hasUnsold && (
              <Button
                variant="outline"
                className="h-auto justify-start gap-4 whitespace-normal px-4 py-4 text-left"
                onClick={handleTakeAlong}
              >
                <ScanLine className="h-6 w-6 shrink-0 text-primary" />
                <span className="font-semibold">{t('registered.takeAlong')}</span>
              </Button>
            )}
            {hasProducts && (
              <Button
                variant="outline"
                className="h-auto py-4 px-4 justify-start gap-4"
                onClick={handleAddExisting}
              >
                <Package className="h-6 w-6 text-primary" />
                <span className="font-semibold">{t('registered.addExisting')}</span>
              </Button>
            )}

            <Button className="h-auto py-4 px-4 justify-start gap-4" onClick={handleCreateNew}>
              <PlusCircle className="h-6 w-6" />
              <span className="font-semibold">{t('registered.createNew')}</span>
            </Button>
          </div>
        )}

        <DialogFooter className="sm:justify-center">
          <Button variant="ghost" onClick={() => handleOpenChange(false)}>
            {itemsClosed ? t('close', { ns: 'common' }) : t('registered.later')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
