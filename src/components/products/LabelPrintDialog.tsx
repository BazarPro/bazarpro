import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { AlertTriangle, Printer } from 'lucide-react';
import { Alert, AlertDescription } from '../ui/alert';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { useApiClient, useQuery } from '../../lib/api/react';
import { api } from '../../lib/api/functions';
import type { Doc, Id } from '../../lib/api/types';
import { getUserFacingErrorMessage } from '../../lib/errors';
import type { LabelFormat } from '../../shared/constants';
import { LABEL_LAYOUTS, clampStart, downloadLabelsPdf } from '../../lib/productQRCodePdf';
import { formatDateDE } from '../../lib/utils';
import { resolveEventFeatures } from '../../shared/eventFeatures';

/** Without a bazaar: all available items, each on the sheet of its next bazaar */
const ALL = 'all';
const MAX_FORMAT_LOOKUP = 500;
const NO_EVENTS: Doc<'events'>[] = [];
const NO_PRODUCTS: LabelProduct[] = [];

type LabelProduct = { _id: Id<'products'>; eventIds?: string[]; sold?: boolean };

interface LabelPrintDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The bazaars the seller is registered for */
  events?: Doc<'events'>[];
  products?: LabelProduct[];
  /** Preselected bazaar, or the bazaar of `selection` */
  eventId?: string;
  /** Print exactly these items, without choosing a bazaar */
  selection?: Id<'products'>[];
  /** Tells the caller how many labels were made */
  onCreated?: (count: number) => void;
}

/**
 * The one dialog for printing labels. Sellers choose a bazaar and get all its unsold items, or
 * `selection` prints given items. Always with the first free place on the sheet (#238).
 */
export function LabelPrintDialog({
  open,
  onOpenChange,
  events = NO_EVENTS,
  products = NO_PRODUCTS,
  eventId,
  selection,
  onCreated,
}: LabelPrintDialogProps) {
  const { t } = useTranslation('seller');
  const client = useApiClient();
  const [choice, setChoice] = useState<string>(ALL);
  const [isCreating, setIsCreating] = useState(false);
  const [startInputs, setStartInputs] = useState<Partial<Record<LabelFormat, string>>>({});

  const available = useMemo(() => products.filter((p) => !p.sold), [products]);

  // Bazaars that are not over yet and have items to label, the next one first
  const bazaars = useMemo(() => {
    const now = Date.now();
    return events
      .filter((event) => event.endDate >= now)
      .map((event) => ({
        event,
        ids: available.filter((p) => p.eventIds?.includes(event._id)).map((p) => p._id),
      }))
      .filter((bazaar) => bazaar.ids.length > 0)
      .sort((a, b) => a.event.startDate - b.event.startDate);
  }, [events, available]);

  useEffect(() => {
    if (!open) return;
    const preselected = bazaars.find((bazaar) => bazaar.event._id === eventId);
    setChoice(preselected?.event._id ?? bazaars[0]?.event._id ?? ALL);
    setStartInputs({});
  }, [open, eventId, bazaars]);

  const bazaar = selection ? undefined : bazaars.find((entry) => entry.event._id === choice);
  const ids = selection ?? (bazaar ? bazaar.ids : available.map((p) => p._id));
  const targetEvent = bazaar?.event._id ?? (selection ? (eventId as Id<'events'>) : undefined);

  // Without a chosen bazaar the backend knows the sheets; the first page of items tells them
  const loaded = useQuery(
    api.labels.getLabelData,
    open && !bazaar && ids.length > 0
      ? { productIds: ids.slice(0, MAX_FORMAT_LOOKUP), eventId: targetEvent }
      : 'skip'
  );
  const format = bazaar?.event.features?.labelFormat ?? loaded?.format ?? 'standard';
  // Items of bazaars with different sheets: each format on its own pages
  const formats = new Map<LabelFormat, number>();
  if (!bazaar) {
    for (const label of loaded?.labels ?? []) {
      const own = label.format ?? format;
      formats.set(own, (formats.get(own) ?? 0) + 1);
    }
  }
  const sections = (formats.size > 1 ? [...formats] : [[format, ids.length] as const]).map(
    ([format, count]) => {
      const { cols, rows } = LABEL_LAYOUTS[format];
      const perPage = cols * rows;
      const startAt = clampStart(Number(startInputs[format] ?? 1), format);
      return { format, count, perPage, startAt, pages: Math.ceil((count + startAt - 1) / perPage) };
    }
  );
  const mixed = sections.length > 1;
  const mark = bazaar && resolveEventFeatures(bazaar.event).labelMark;
  // Given items: the labels themselves tell
  const numbered =
    mark === 'sellerNumber' ||
    (!bazaar && !!loaded?.labels.some((label) => label.sellerNumber !== undefined));

  // Another seller of this bazaar has the same pattern, the labels differ by the extra letter only
  const clashes = useQuery(
    api.labels.getSortMarkClashes,
    open && targetEvent ? { eventIds: [targetEvent] } : 'skip'
  );
  const clash = !!targetEvent && !!clashes?.includes(targetEvent);

  const create = async () => {
    setIsCreating(true);
    try {
      const count = await downloadLabelsPdf(
        client,
        ids,
        targetEvent,
        mixed
          ? Object.fromEntries(sections.map(({ format, startAt }) => [format, startAt]))
          : sections[0].startAt
      );
      toast.success(t('labels.created', { count }));
      onCreated?.(count);
      onOpenChange(false);
    } catch (e) {
      toast.error(getUserFacingErrorMessage(e));
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('labels.title')}</DialogTitle>
          <DialogDescription>{t('labels.text')}</DialogDescription>
        </DialogHeader>

        {/* min-w-0: long bazaar titles must not widen the dialog beyond the screen */}
        <div className="min-w-0 space-y-4">
          {!selection && (
            <Select value={choice} onValueChange={setChoice}>
              <SelectTrigger
                aria-label={t('labels.bazaar')}
                className="w-full min-w-0 *:data-[slot=select-value]:block *:data-[slot=select-value]:truncate"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="max-w-[calc(100vw-2rem)]">
                {bazaars.map(({ event }) => (
                  <SelectItem key={event._id} value={event._id} className="whitespace-normal">
                    {event.title} · {formatDateDE(event.startDate)}
                  </SelectItem>
                ))}
                <SelectItem value={ALL}>{t('labels.allAvailable')}</SelectItem>
              </SelectContent>
            </Select>
          )}

          <div className="rounded-lg border bg-muted/40 p-3 text-sm space-y-1">
            {sections.map(({ format, count, pages, perPage }) => (
              <div key={format} className="space-y-1 not-first:pt-1.5">
                <p className="font-medium">
                  {t('labels.summary', {
                    labels: t('labels.labelCount', { count }),
                    pages: t('labels.pageCount', { count: pages }),
                  })}
                </p>
                <p className="text-muted-foreground">
                  {t(format === 'small' ? 'labels.formatSmall' : 'labels.formatStandard', {
                    perPage,
                  })}
                </p>
              </div>
            ))}
            {mark === 'universal' && (
              <p className="text-muted-foreground">{t('labels.reusableUniversal')}</p>
            )}
            {mark === 'none' && <p className="text-muted-foreground">{t('labels.reusable')}</p>}
          </div>

          {numbered && (
            <Alert variant="warning">
              <AlertTriangle />
              <AlertDescription>{t('labels.numbered')}</AlertDescription>
            </Alert>
          )}
          {clash && (
            <Alert variant="warning">
              <AlertTriangle />
              <AlertDescription>{t('labels.clash')}</AlertDescription>
            </Alert>
          )}

          {sections.map(({ format, perPage }) => (
            <div key={format} className="space-y-1.5">
              <Label htmlFor={`label-start-${format}`}>
                {!mixed
                  ? t('labels.startAt')
                  : t(format === 'small' ? 'labels.startAtSmall' : 'labels.startAtStandard')}
              </Label>
              <Input
                id={`label-start-${format}`}
                type="number"
                inputMode="numeric"
                min={1}
                max={perPage}
                className="max-w-24"
                value={startInputs[format] ?? '1'}
                onChange={(e) =>
                  setStartInputs((inputs) => ({ ...inputs, [format]: e.target.value }))
                }
              />
              <p className="text-xs text-muted-foreground">
                {t('labels.startAtHint', { perPage })}
              </p>
            </div>
          ))}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('actions.cancel', { ns: 'common' })}
          </Button>
          <Button
            loading={isCreating}
            onClick={() => void create()}
            disabled={isCreating || ids.length === 0}
          >
            <Printer className="mr-2 h-4 w-4" />
            {isCreating ? t('myProducts.pdfCreating') : t('labels.download')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
