import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { countryName } from '../../i18n/countries';
import { api } from '../../lib/api/functions';
import { useMutation, useQuery } from '../../lib/api/react';
import type { FunctionArgs, Id, VendorWithCalculations } from '../../lib/api/types';
import { getUserFacingErrorMessage } from '../../lib/errors';
import { useDisconnected } from '../../lib/offlineMode';
import { resolveEventFeatures } from '../../shared/eventFeatures';
import { admitsPostalCode, formatRegion, postalRegion } from '../../shared/postalCodes';
import { TEXT_LIMITS } from '../../shared/textLimits';
import { sameSellers, splitName } from '../../lib/walkInDetails';
import { SellerNumberBadge } from '../sellers/SellerNumberBadge';
import { Button } from '../ui/button';
import { CountrySelect } from '../ui/country-select';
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

const DEFAULT_COUNTRY = 'DE';
const MAX_KNOWN = 3;

type Details = Required<Omit<FunctionArgs<typeof api.walkInSellers.createWalkInSeller>, 'eventId'>>;

const detailsOf = (seller?: VendorWithCalculations): Details => ({
  firstName: seller?.firstName ?? '',
  lastName: seller?.lastName ?? '',
  phone: seller?.phone ?? '',
  contactEmail: seller?.contactEmail ?? '',
  street: seller?.street ?? '',
  zipCode: seller?.zipCode ?? '',
  city: seller?.city ?? '',
  country: seller?.country || DEFAULT_COUNTRY,
});

/**
 * The team registers a seller who came without an account, or corrects what was written down
 * (`seller`): nobody else can. A bazaar that proves who sold what needs the address (#473).
 */
export function WalkInSellerDialog({
  eventId,
  seller,
  withContact = true,
  open,
  onOpenChange,
  vendors,
  initialName = '',
  onCreated,
  onOpenSeller,
}: {
  eventId: Id<'events'>;
  seller?: VendorWithCalculations;
  /** The sellers there are, to notice when somebody is entered twice */
  vendors?: readonly VendorWithCalculations[];
  /** What was searched for before, so nobody types it again */
  initialName?: string;
  /** Without the right to the sellers' data nobody sees phone and mail, so they stay as they are */
  withContact?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (sellerId: Id<'users'>) => void;
  /** Goes on with a seller who is there already */
  onOpenSeller?: (sellerId: Id<'users'>) => void;
}) {
  const { t } = useTranslation(['organizer', 'account', 'common']);
  const createSeller = useMutation(api.walkInSellers.createWalkInSeller);
  const updateSeller = useMutation(api.walkInSellers.updateWalkInSeller);
  const event = useQuery(api.events.getEvent, open ? { id: eventId } : 'skip');
  const disconnected = useDisconnected();
  const [details, setDetails] = useState(() => detailsOf(seller));
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (open) setDetails({ ...detailsOf(seller), ...(!seller && splitName(initialName)) });
    // Only when the dialog opens: live updates of the seller must not reset the form
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const features = event ? resolveEventFeatures(event) : undefined;
  const region = postalRegion(event?.features);
  const needsAddress = !!features?.fixedSellerData;
  const complete =
    [details.firstName, details.lastName].every((part) => part.trim()) &&
    (!needsAddress || [details.street, details.zipCode, details.city].every((part) => part.trim()));
  const outsideRegion =
    !!region &&
    details.zipCode.trim().length >= 4 &&
    !admitsPostalCode(region, details.zipCode, details.country);

  const known = seller ? [] : sameSellers(vendors, details);

  const submit = async (submitted: FormEvent) => {
    submitted.preventDefault();
    // Opened from the check before an acceptance, which asks itself
    submitted.stopPropagation();
    if (!complete || isSaving) return;
    setIsSaving(true);
    const name = `${details.firstName.trim()} ${details.lastName.trim()}`;
    try {
      if (seller) {
        const before = detailsOf(seller);
        const changes = Object.fromEntries(
          Object.entries(details).filter(
            ([field, value]) => value !== before[field as keyof Details]
          )
        );
        await updateSeller({ eventId, sellerId: seller._id, ...changes });
        toast.success(t('walkIn.updated', { name }));
        onOpenChange(false);
        return;
      }
      const sellerId = await createSeller({
        eventId,
        firstName: details.firstName,
        lastName: details.lastName,
        contactEmail: details.contactEmail || undefined,
        phone: details.phone || undefined,
        street: details.street || undefined,
        zipCode: details.zipCode || undefined,
        city: details.city || undefined,
        country: details.country,
      });
      toast.success(t('walkIn.created', { name }));
      onOpenChange(false);
      onCreated?.(sellerId);
    } catch (error) {
      toast.error(t(seller ? 'walkIn.updateFailed' : 'walkIn.createFailed'), {
        description: getUserFacingErrorMessage(error),
      });
    } finally {
      setIsSaving(false);
    }
  };

  const field = (
    name: Exclude<keyof Details, 'country'>,
    label: string,
    props: React.ComponentProps<typeof Input>,
    hint?: ReactNode
  ) => (
    <div className="space-y-2">
      <Label htmlFor={`walkin-${name}`}>{label}</Label>
      <Input
        id={`walkin-${name}`}
        value={details[name]}
        onChange={(e) => setDetails((current) => ({ ...current, [name]: e.target.value }))}
        // The seller's details, not those of whoever types them in
        autoComplete="off"
        {...props}
      />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
  const addressLabel = (key: 'street' | 'zipCode' | 'city') =>
    `${t(`profile.${key}`, { ns: 'account' })}${needsAddress ? ' *' : ''}`;

  return (
    <Dialog open={open} onOpenChange={(next) => !isSaving && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogTitle>
              {t(seller ? 'walkIn.editTitle' : 'walkIn.title', { name: seller?.name })}
            </DialogTitle>
            <DialogDescription>{t(seller ? 'walkIn.editText' : 'walkIn.text')}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            {features?.privateSellersOnly && !seller && (
              <Notice>{t('walkIn.privateSellersOnly')}</Notice>
            )}
            {region && (
              <Notice variant={outsideRegion ? 'warning' : 'default'}>
                {t(outsideRegion ? 'walkIn.outsideRegion' : 'walkIn.region', {
                  codes: formatRegion(region, 12, countryName),
                })}
              </Notice>
            )}
            <div className="grid grid-cols-2 gap-3">
              {field('firstName', t('walkIn.firstName'), { maxLength: TEXT_LIMITS.personName })}
              {field('lastName', t('walkIn.lastName'), { maxLength: TEXT_LIMITS.personName })}
            </div>
            {known.length > 0 && (
              <Notice variant="warning" role="status" title={t('walkIn.known')}>
                <ul className="mt-2 space-y-1.5">
                  {known.slice(0, MAX_KNOWN).map((vendor) => (
                    <li key={vendor._id} className="flex items-center gap-2 text-foreground">
                      <span className="min-w-0 flex-1 break-words">
                        <span className="font-medium">{vendor.name}</span>{' '}
                        <SellerNumberBadge number={vendor.sellerNumber} />
                        {vendor.city && (
                          <span className="block text-xs text-muted-foreground">{vendor.city}</span>
                        )}
                      </span>
                      {onOpenSeller && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={t('walkIn.openKnown', { name: vendor.name })}
                          onClick={() => {
                            onOpenChange(false);
                            onOpenSeller(vendor._id);
                          }}
                        >
                          {t('walkIn.open')}
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </Notice>
            )}
            {field(
              'street',
              addressLabel('street'),
              { maxLength: TEXT_LIMITS.address },
              needsAddress ? t('walkIn.addressNeeded') : t('walkIn.addressOptional')
            )}
            <div className="grid grid-cols-[2fr_3fr] gap-3">
              {field('zipCode', addressLabel('zipCode'), {
                maxLength: 12,
                inputMode: 'numeric',
              })}
              {field('city', addressLabel('city'), { maxLength: TEXT_LIMITS.address })}
            </div>
            <div className="space-y-2">
              <Label htmlFor="walkin-country">{t('profile.country', { ns: 'account' })}</Label>
              <CountrySelect
                id="walkin-country"
                autoComplete="off"
                saved={seller?.country}
                value={details.country}
                onChange={(e) => {
                  const country = e.target.value;
                  setDetails((current) => ({ ...current, country }));
                }}
              />
            </div>
            {withContact && (
              <>
                {field('phone', t('walkIn.phone'), { type: 'tel' })}
                {field('contactEmail', t('walkIn.email'), { type: 'email' }, t('walkIn.emailHint'))}
              </>
            )}
            {disconnected && (
              <Notice variant="warning">{t('products.offline.needsInternet')}</Notice>
            )}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isSaving}
            >
              {t('actions.cancel', { ns: 'common' })}
            </Button>
            <Button
              type="submit"
              loading={isSaving}
              disabled={isSaving || !complete || disconnected}
            >
              {seller
                ? t(isSaving ? 'actions.saving' : 'actions.save', { ns: 'common' })
                : t(
                    isSaving
                      ? 'walkIn.creating'
                      : known.length > 0
                        ? 'walkIn.createAnyway'
                        : 'walkIn.create'
                  )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
