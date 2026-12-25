import { useEffect, useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { api } from '../../lib/api/functions';
import { useMutation } from '../../lib/api/react';
import type { BazaarAlert } from '../../lib/api/types';
import { RADII, loadPlaces, suggestPlaces, type Places } from '../../lib/bazaarSearch';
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
import { FieldError } from '../ui/field-error';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { NativeSelect } from '../ui/native-select';

interface BazaarAlertDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The place saved so far */
  alert: BazaarAlert | null;
  /** What the search shows, taken over for the first place */
  searched?: { place: string; radiusKm: number | undefined; here: boolean };
}

/** Where a seller wants to hear of new registrations (#445). Saving switches the mails on. */
export function BazaarAlertDialog(props: BazaarAlertDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {/* Mounted with each opening, so it starts with what is saved by then */}
        <AlertForm {...props} />
      </DialogContent>
    </Dialog>
  );
}

function AlertForm({ onOpenChange, alert, searched }: BazaarAlertDialogProps) {
  const { t } = useTranslation(['events', 'common']);
  const save = useMutation(api.bazaarAlerts.save);
  const remove = useMutation(api.bazaarAlerts.remove);
  const [place, setPlace] = useState(alert?.place ?? searched?.place ?? '');
  const [radiusKm, setRadiusKm] = useState<number>(
    alert?.radiusKm ?? (searched ? (searched.radiusKm ?? Math.max(...RADII)) : 25)
  );
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [places, setPlaces] = useState<Places>();
  const id = useId();

  useEffect(() => {
    let live = true;
    // Only the suggestions need them
    loadPlaces().then(
      (loaded) => live && setPlaces(loaded),
      () => undefined
    );
    return () => {
      live = false;
    };
  }, []);

  const run = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setError(undefined);
    try {
      await action();
      toast.success(done);
      onOpenChange(false);
    } catch (failure) {
      setError(getUserFacingErrorMessage(failure));
    } finally {
      setBusy(false);
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(() => save({ place: place.trim(), radiusKm }), t('alert.saved'));
  };

  return (
    <form onSubmit={submit} className="contents">
      <DialogHeader>
        <DialogTitle>{t('alert.title')}</DialogTitle>
        <DialogDescription>{t('alert.text')}</DialogDescription>
      </DialogHeader>
      <div className="space-y-2">
        <div className="grid grid-cols-[1fr_7rem] gap-3">
          <div className="space-y-2">
            <Label htmlFor={`${id}-place`}>{t('finder.where')}</Label>
            <Input
              id={`${id}-place`}
              value={place}
              onChange={(change) => setPlace(change.target.value)}
              placeholder={t('finder.wherePlaceholder')}
              list={`${id}-places`}
              autoComplete="postal-code"
              maxLength={100}
              required
              aria-invalid={!!error}
              aria-describedby={error ? `${id}-error` : undefined}
            />
            <datalist id={`${id}-places`}>
              {(places ? suggestPlaces(places, place) : []).map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${id}-radius`}>{t('finder.radius')}</Label>
            <NativeSelect
              id={`${id}-radius`}
              value={radiusKm}
              onChange={(change) => setRadiusKm(Number(change.target.value))}
            >
              {RADII.map((km) => (
                <option key={km} value={km}>
                  {t('finder.km', { km })}
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>
        <div aria-live="polite">
          <FieldError id={`${id}-error`}>{error}</FieldError>
        </div>
        {!alert && searched?.here && (
          <p className="text-sm text-muted-foreground">{t('alert.notHere')}</p>
        )}
      </div>
      <DialogFooter>
        {alert ? (
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => void run(() => remove({}), t('alert.removed'))}
          >
            {t(alert.enabled ? 'alert.remove' : 'alert.forget')}
          </Button>
        ) : (
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t('common:actions.cancel')}
          </Button>
        )}
        <Button type="submit" disabled={busy || !place.trim()}>
          {alert?.enabled ? t('common:actions.save') : t('alert.enable')}
        </Button>
      </DialogFooter>
    </form>
  );
}
