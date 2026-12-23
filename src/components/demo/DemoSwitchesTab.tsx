import { Settings2 } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api/functions';
import { useMutation } from '../../lib/api/react';
import { Button } from '../ui/button';
import { Switch } from '../ui/switch';
import type { RunDemoAction } from './DemoToolsPanel';
import type { DemoOverview } from './demoPhases';
import { useDemoAccount } from './useDemoAccount';

export function DemoSwitchesTab({
  tools,
  busy,
  run,
}: {
  tools: DemoOverview;
  busy: boolean;
  run: RunDemoAction;
}) {
  const { t } = useTranslation('admin');
  const setEvent = useMutation(api.demoTools.setEvent);
  const setFlag = useMutation(api.demoTools.setFlag);
  const event = tools.event;
  const { switchTo } = useDemoAccount(event?._id);
  const organizer = tools.accounts.find((account) => account.role === 'organizer');

  return (
    <div className="space-y-4">
      {event && (
        <section>
          <h3 className="mb-1 text-xs font-medium text-muted-foreground">
            {t('demoTools.switches.event')}
          </h3>
          {(['registrationOpen', 'itemRegistrationOpen', 'approved'] as const).map((key) => (
            <SwitchRow
              key={key}
              label={t(`demoTools.switches.${key}`)}
              checked={event[key]}
              disabled={busy}
              onChange={(value) => void run(() => setEvent({ eventId: event._id, [key]: value }))}
            />
          ))}
          {organizer && (
            <Button
              variant="outline"
              className="mt-2 w-full"
              disabled={busy}
              onClick={() =>
                void run(() => switchTo(organizer, `/events/view/${event._id}/settings`))
              }
            >
              <Settings2 />
              {t('demoTools.switches.allSettings')}
            </Button>
          )}
        </section>
      )}
      <section>
        <h3 className="mb-1 text-xs font-medium text-muted-foreground">
          {t('demoTools.switches.instance')}
        </h3>
        {tools.flags.map(({ key, value }) => (
          <SwitchRow
            key={key}
            label={t(`features.flags.${key}.title` as 'features.flags.is_login_enabled.title')}
            checked={value}
            disabled={busy}
            onChange={(next) => void run(() => setFlag({ key, value: next }))}
          />
        ))}
      </section>
    </div>
  );
}

function SwitchRow({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (value: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <label htmlFor={id} className="cursor-pointer text-sm">
        {label}
      </label>
      <Switch
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(value) => onChange(value === true)}
      />
    </div>
  );
}
