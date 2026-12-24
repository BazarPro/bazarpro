import { HandCoins, HeartHandshake, PackageCheck, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { currentLocale } from '../../i18n';
import { api } from '../../lib/api/functions';
import { useMutation } from '../../lib/api/react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import type { RunDemoAction } from './DemoToolsPanel';
import type { DemoEvent } from './demoPhases';

/** As in the backend (modules::demo_tools) */
const MAX = 20;

export function DemoDataTab({
  event,
  busy,
  run,
}: {
  event: DemoEvent;
  busy: boolean;
  run: RunDemoAction;
}) {
  const { t } = useTranslation('admin');
  const addSellers = useMutation(api.demoTools.addSellers);
  const handInItems = useMutation(api.demoTools.handInItems);
  const sellItems = useMutation(api.demoTools.sellItems);
  const fillShifts = useMutation(api.demoTools.fillShifts);
  const [sellers, setSellers] = useState('5');
  const [items, setItems] = useState('5');
  const args = { eventId: event._id };

  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-4 gap-2 text-center">
        {(['sellers', 'announced', 'handedIn', 'sold'] as const).map((key) => (
          <div key={key} className="flex min-w-0 flex-col-reverse rounded-lg bg-muted px-1 py-2">
            <dt className="truncate text-xs text-muted-foreground">{t(`demoTools.data.${key}`)}</dt>
            <dd className="text-lg font-semibold tabular-nums" data-testid={`demo-tools-${key}`}>
              {event[key]}
            </dd>
          </div>
        ))}
      </dl>
      <form
        onSubmit={(submit) => {
          submit.preventDefault();
          void run(async () => {
            const { count } = await addSellers({
              ...args,
              sellers: Number(sellers),
              items: Number(items),
              locale: currentLocale(),
            });
            if (count > 0) toast.success(t('demoTools.data.added', { count }));
            else toast.info(t('demoTools.data.addedNone'));
          });
        }}
        className="rounded-lg border p-3"
      >
        <p className="mb-2 text-sm font-medium">{t('demoTools.data.addTitle')}</p>
        <div className="flex items-end gap-2">
          <NumberField
            id="demo-tools-sellers"
            label={t('demoTools.data.sellerCount')}
            min={1}
            value={sellers}
            onChange={setSellers}
          />
          <NumberField
            id="demo-tools-items"
            label={t('demoTools.data.itemCount')}
            min={0}
            value={items}
            onChange={setItems}
          />
        </div>
        <Button type="submit" className="mt-3 w-full" disabled={busy}>
          <UserPlus />
          {t('demoTools.data.add')}
        </Button>
      </form>
      <div className="space-y-2">
        <Button
          variant="outline"
          className="w-full"
          disabled={busy || event.announced === 0}
          onClick={() =>
            void run(async () => {
              const { count } = await handInItems(args);
              toast.success(t('demoTools.data.handedInDone', { count }));
            })
          }
        >
          <PackageCheck />
          {t('demoTools.data.handIn')}
        </Button>
        <Button
          variant="outline"
          className="w-full"
          disabled={busy || event.handedIn === 0}
          onClick={() =>
            void run(async () => {
              const { count } = await sellItems(args);
              toast.success(t('demoTools.data.soldDone', { count }));
            })
          }
        >
          <HandCoins />
          {t('demoTools.data.sell')}
        </Button>
        <Button
          variant="outline"
          className="w-full"
          disabled={busy || event.shiftEntries >= event.shiftPlaces}
          onClick={() =>
            void run(async () => {
              const { count } = await fillShifts(args);
              if (count > 0) toast.success(t('demoTools.data.shiftsDone', { count }));
              else toast.info(t('demoTools.data.shiftsNone'));
            })
          }
        >
          <HeartHandshake />
          {event.shiftPlaces > 0
            ? t('demoTools.data.shifts', { taken: event.shiftEntries, places: event.shiftPlaces })
            : t('demoTools.data.noShifts')}
        </Button>
      </div>
    </div>
  );
}

function NumberField({
  id,
  label,
  min,
  value,
  onChange,
}: {
  id: string;
  label: string;
  min: number;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="min-w-0 flex-1">
      <Label htmlFor={id} className="mb-1 text-xs text-muted-foreground">
        {label}
      </Label>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        required
        min={min}
        max={MAX}
        value={value}
        onChange={(change) => onChange(change.target.value)}
      />
    </div>
  );
}
