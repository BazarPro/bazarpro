import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { useChange } from '../../hooks/useChange';
import { api } from '../../lib/api/functions';
import { useMutation, useOptionalQuery } from '../../lib/api/react';
import type { Id } from '../../lib/api/types';
import { Switch } from '../ui/switch';

/** "Ich habe keinen Drucker": the team prints the labels and hands them out at the drop-off */
export function PrintHelpSwitch({ eventId }: { eventId: Id<'events'> }) {
  const { t } = useTranslation('seller');
  const id = useId();
  const printing = useOptionalQuery(api.labels.getMyPrintHelp, {});
  const askForPrint = useMutation(api.labels.askForPrint);
  const { run, busy } = useChange();
  const asked = !!printing?.includes(eventId);
  return (
    <div className="flex items-center gap-3 rounded-lg border p-3">
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="cursor-pointer text-sm font-semibold">
          {t('labels.noPrinter')}
        </label>
        <p id={`${id}-text`} className="text-xs text-muted-foreground">
          {t(asked ? 'labels.noPrinterAsked' : 'labels.noPrinterText')}
        </p>
      </div>
      <Switch
        id={id}
        aria-describedby={`${id}-text`}
        checked={asked}
        disabled={busy || printing === undefined}
        onCheckedChange={(value) => {
          const wanted = value === true;
          void run(
            () => askForPrint({ eventId, wanted }),
            t(wanted ? 'labels.noPrinterSaved' : 'labels.noPrinterTakenBack')
          );
        }}
      />
    </div>
  );
}
