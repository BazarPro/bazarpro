import { useState } from 'react';
import { Check, Copy, KeyRound, Link2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import type { Doc } from '../../lib/api/types';
import { api } from '../../lib/api/functions';
import { useMutation } from '../../lib/api/react';
import { getUserFacingErrorMessage } from '../../lib/errors';
import { formatDateTimeDE } from '../../lib/utils';
import { useNowPassing } from '../../hooks/useNowPassing';
import {
  getItemRegistrationState,
  getRegistrationState,
  registrationTimes,
  resolveEventFeatures,
} from '../../shared/eventFeatures';
import { VISIBILITY_OPTIONS } from '../../constants/records';
import { Button } from '../ui/button';
import { spotsLeft } from './registrationText';
import { Meter } from './Meter';
import { RegistrationBar } from './RegistrationBar';

type RegistrationPanelEvent = Pick<
  Doc<'events'>,
  | '_id'
  | 'features'
  | 'vendorLimit'
  | 'sellerCount'
  | 'accessCode'
  | 'visibility'
  | 'startDate'
  | 'endDate'
  | 'sellerLogistics'
>;

/**
 * How new sellers get in, in one slim bar above the sellers: whether the registration is
 * open (with the organizer's switch), the places taken, and whether a code is needed.
 * The details are one tap away in the settings.
 */
export function RegistrationPanel({
  event,
  canSwitch,
  sellers,
}: {
  event: RegistrationPanelEvent;
  /** Only the organizer opens and closes the registration */
  canSwitch: boolean;
  /**
   * The sellers of the list below. The backend counts the places taken only for a bazaar
   * with a limit (`sellerCount`); without one, this number is shown.
   */
  sellers?: number;
}) {
  const { t } = useTranslation('organizer');
  const setRegistrationOpen = useMutation(api.events.setRegistrationOpen);
  const [isSaving, setIsSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const now = useNowPassing([...registrationTimes(event), event.endDate]);
  if (event.endDate < now) return null;

  const state = getRegistrationState(event, now);
  const limit = event.vendorLimit && event.vendorLimit > 0 ? event.vendorLimit : undefined;
  const left = spotsLeft(event);
  const taken = event.sellerCount ?? sellers ?? 0;
  const full = left === 0;
  const code = event.accessCode?.trim() || undefined;
  const linkOnly = event.visibility === 'approved';
  // The team chooses (#419): the limit closes nothing, there is a waiting list
  const applies = resolveEventFeatures(event).applications;

  const tone = !state.open
    ? state.reason === 'notYet'
      ? 'waiting'
      : 'closed'
    : full && !applies
      ? 'full'
      : 'open';
  const statusText = {
    open: t(applies ? 'registrationPanel.applications' : 'registrationPanel.open'),
    full: t('registrationPanel.full'),
    waiting: t('registrationPanel.notYet'),
    closed: t('registrationPanel.closed'),
  }[tone];
  const statusDetail = !state.open
    ? state.reason === 'notYet'
      ? t('registrationPanel.opensAt', { time: formatDateTimeDE(state.opensAt) })
      : t(
          state.reason === 'items'
            ? 'registrationPanel.itemsClosed'
            : 'registrationPanel.invitationOnly'
        )
    : t('registrationPanel.until', { time: formatDateTimeDE(state.closesAt) });

  const toggle = async () => {
    setIsSaving(true);
    try {
      await setRegistrationOpen({ eventId: event._id, open: !state.open });
      toast.success(
        t(
          state.open
            ? 'registrationPanel.closedToast'
            : !getItemRegistrationState(event, now).open
              ? 'registrationPanel.openedWithItemsToast'
              : 'registrationPanel.openedToast'
        )
      );
    } catch (error) {
      toast.error(getUserFacingErrorMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  const copyCode = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error(t('registrationPanel.copyFailed'));
    }
  };

  const label = t(
    state.open
      ? 'registrationPanel.close'
      : state.reason === 'notYet'
        ? 'registrationPanel.openNow'
        : 'registrationPanel.reopen'
  );
  return (
    <RegistrationBar
      title={t('registrationPanel.title')}
      testId="registration-panel"
      detailsId="registration-details"
      tone={tone}
      statusText={statusText}
      statusDetail={statusDetail}
      controls={
        canSwitch
          ? {
              open: state.open,
              saving: isSaving,
              toggle,
              label,
              action:
                !state.open && state.reason === 'notYet'
                  ? label
                  : t(
                      state.open
                        ? 'itemRegistrationPanel.closeShort'
                        : 'itemRegistrationPanel.reopenShort'
                    ),
              edit: t('registrationPanel.edit'),
              href: `/events/view/${event._id}/settings?tab=registration`,
            }
          : undefined
      }
    >
      {limit !== undefined ? (
        <>
          <Meter
            icon={<Users className="size-4" />}
            taken={taken}
            limit={limit}
            unit={t('registrationPanel.placesUnit')}
            label={t('registrationPanel.places')}
            leftText={t('registrationPanel.left', { count: left ?? 0 })}
            fullText={t('registrationPanel.noneLeft')}
          />
          {/* Else the places taken look like a wrong number of sellers (#479) */}
          {sellers !== undefined && sellers > taken && (
            <span className="text-muted-foreground">{t('team.noPlaceNeeded')}</span>
          )}
        </>
      ) : (
        <div className="flex items-center gap-2" title={t('registrationPanel.unlimitedHint')}>
          <Users className="size-4 text-muted-foreground" />
          <span>
            <span className="font-semibold">
              {t('registrationPanel.summarySellers', { count: taken })}
            </span>
            <span className="text-muted-foreground"> · {t('registrationPanel.unlimited')}</span>
          </span>
        </div>
      )}

      <div className="flex min-w-0 items-center gap-2">
        <KeyRound className="size-4 shrink-0 text-muted-foreground" />
        {code ? (
          <>
            <code
              className="rounded-md border border-dashed bg-muted/60 px-1.5 py-0.5 font-mono font-semibold tracking-wider"
              title={t('registrationPanel.codeNeeded')}
            >
              {code}
            </code>
            <Button
              variant="ghost"
              size="icon"
              className="size-7 shrink-0"
              aria-label={t('registrationPanel.copyCode')}
              title={t('registrationPanel.copyCode')}
              onClick={() => void copyCode()}
            >
              {copied ? (
                <Check className="size-4 text-success-soft-foreground" />
              ) : (
                <Copy className="size-4" />
              )}
            </Button>
          </>
        ) : (
          <span
            className="font-semibold"
            title={t(
              applies ? 'registrationPanel.noCodeApplyHint' : 'registrationPanel.noCodeHint'
            )}
          >
            {t('registrationPanel.noCode')}
          </span>
        )}
        <span className="inline-flex items-center gap-1 text-muted-foreground">
          · {linkOnly && <Link2 className="size-3.5" />}
          {VISIBILITY_OPTIONS[event.visibility].title}
        </span>
      </div>
    </RegistrationBar>
  );
}
