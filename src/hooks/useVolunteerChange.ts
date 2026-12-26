import { useTranslation } from 'react-i18next';
import { api } from '../lib/api/functions';
import { useMutation } from '../lib/api/react';
import type { Id } from '../lib/api/types';
import type { VolunteerAction } from '../shared/volunteers';
import { useChange } from './useChange';

/** Saves one change of the volunteer plan at a time and says how it went. */
export function useVolunteerChange(eventId: Id<'events'>) {
  const { t } = useTranslation('volunteers');
  const change = useMutation(api.volunteers.change);
  const { run, busy } = useChange();
  const save = (action: VolunteerAction, message = t('saved')) =>
    run(() => change({ eventId, action }), message);
  return { save, busy };
}

export type SaveVolunteerChange = ReturnType<typeof useVolunteerChange>['save'];
