import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { api } from '../lib/api/functions';
import { useMutation } from '../lib/api/react';
import type { Id } from '../lib/api/types';
import { getUserFacingErrorMessage } from '../lib/errors';
import type { VolunteerAction } from '../shared/volunteers';

/** Saves one change of the volunteer plan at a time and says how it went. */
export function useVolunteerChange(eventId: Id<'events'>) {
  const { t } = useTranslation('events');
  const change = useMutation(api.volunteers.change);
  const running = useRef(false);
  const [busy, setBusy] = useState(false);

  const save = async (action: VolunteerAction, message = t('volunteers.saved')) => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    try {
      await change({ eventId, action });
      toast.success(message);
      return true;
    } catch (error) {
      toast.error(getUserFacingErrorMessage(error));
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return { save, busy };
}

export type SaveVolunteerChange = ReturnType<typeof useVolunteerChange>['save'];
