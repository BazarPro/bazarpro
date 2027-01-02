import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { InfoTip } from '../ui/info-tip';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Notice } from '../ui/notice';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs';
import { PrintFrame } from '../print/PrintDialog';
import { usePrintLibrary } from '../print/usePrintLibrary';
import { LabelPlaces } from './LabelPlaces';
import { PrintHelpSwitch } from './PrintHelpSwitch';
import { useApiClient, useQuery } from '../../lib/api/react';
import { api } from '../../lib/api/functions';
import type { Doc, Id } from '../../lib/api/types';
import type { LabelFormat } from '../../shared/constants';
import {
  clampStart,
  labelPage,
  labelsPerPage,
  loadLabels,
  pageCount,
  type LabelSection,
} from '../../lib/labelSheets';
import { getUserFacingErrorMessage } from '../../lib/errors';
import { formatDateDE } from '../../lib/utils';
import { resolveEventFeatures } from '../../shared/eventFeatures';
import { useChange } from '../../hooks/useChange';

/** Without a bazaar: all available items, each on the sheet of its next bazaar */
const ALL = 'all';
const NO_EVENTS: Doc<'events'>[] = [];
const NO_PRODUCTS: LabelProduct[] = [];

const loadLibrary = async () => {
  const [labels, { previewPage }] = await Promise.all([
    import('../../lib/productQRCodePdf'),
    import('../../lib/pdfPreview'),
  ]);
  return { ...labels, previewPage };
};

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
  /** `selection` is all there is, not picked by hand: offers those without a label alone */
  offerMissing?: boolean;
  /** Tells the caller how many labels were made */
  onCreated?: (count: number) => void;
}

/**
 * The one dialog for printing labels: the sheet as it is printed, with its first free place to
 * tap (#238). Sellers choose a bazaar and get its unsold items, or `selection` prints given
 * items; where some have their label already, those without come first.
 */
export function LabelPrintDialog({
  open,
  onOpenChange,
  events = NO_EVENTS,
  products = NO_PRODUCTS,
  eventId,
  selection,
  offerMissing = !selection,
  onCreated,
}: LabelPrintDialogProps) {
  const { t } = useTranslation('seller');
  const client = useApiClient();
  const [chosen, setChosen] = useState<string>();
  const { run, busy } = useChange();
  const [startInputs, setStartInputs] = useState<Partial<Record<LabelFormat, string>>>({});
  const [printAll, setPrintAll] = useState(false);
  const [page, setPage] = useState(0);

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
    setChosen(undefined);
    setStartInputs({});
    setPrintAll(false);
  }, [open, eventId]);

  // Until somebody chooses: the given bazaar or the next one. New data must not change a choice
  const has = (id: string | undefined) => bazaars.some(({ event }) => event._id === id);
  const choice =
    chosen === ALL || has(chosen)
      ? chosen!
      : has(eventId)
        ? eventId!
        : (bazaars[0]?.event._id ?? ALL);

  const bazaar = selection ? undefined : bazaars.find((entry) => entry.event._id === choice);
  const ids = selection ?? (bazaar ? bazaar.ids : available.map((p) => p._id));
  const targetEvent = bazaar?.event._id ?? (selection ? (eventId as Id<'events'>) : undefined);

  const key = ids.join();
  const [loaded, setLoaded] = useState<{
    of: string;
    sections?: LabelSection[];
    error?: string;
  }>();
  const request = `${targetEvent ?? ''}:${key}`;
  useEffect(() => {
    if (!open || !key) return;
    let wanted = true;
    setPage(0);
    loadLabels(client, key.split(',') as Id<'products'>[], targetEvent).then(
      (sections) => wanted && setLoaded({ of: request, sections }),
      (error: unknown) =>
        wanted && setLoaded({ of: request, error: getUserFacingErrorMessage(error) })
    );
    return () => {
      wanted = false;
    };
  }, [client, open, key, targetEvent, request]);
  const current = loaded?.of === request ? loaded : undefined;

  const everything = current?.sections?.flatMap(({ labels }) => labels) ?? [];
  const missing = offerMissing ? everything.filter((label) => label.missing).length : 0;
  // A choice only where there is one
  const choosable = missing > 0 && missing < everything.length;
  const onlyMissing = choosable && !printAll;
  const sections = useMemo(
    () =>
      (current?.sections ?? [])
        .map(({ format, labels }) => ({
          format,
          labels: onlyMissing ? labels.filter((label) => label.missing) : labels,
          startAt: clampStart(Number(startInputs[format] ?? 1), format),
        }))
        .filter(({ labels }) => labels.length > 0),
    [current, onlyMissing, startInputs]
  );
  const mixed = sections.length > 1;
  const printed = sections.flatMap(({ labels }) => labels);
  const mark = bazaar && resolveEventFeatures(bazaar.event).labelMark;
  const numbered = printed.some((label) => label.sellerNumber !== undefined);
  const sortMarked = printed.some((label) => label.sortCode !== undefined);
  const explanations = [
    sortMarked && t('labels.sortMark'),
    mark === 'universal' && t('labels.reusableUniversal'),
    mark === 'none' && t('labels.reusable'),
  ].filter((text) => text !== false && text !== undefined);

  // Another seller of this bazaar has the same pattern, the labels differ by the extra letter only
  const clashes = useQuery(
    api.labels.getSortMarkClashes,
    open && targetEvent ? { eventIds: [targetEvent] } : 'skip'
  );
  const clash = !!targetEvent && !!clashes?.includes(targetEvent);

  // Each format has its own sheets, one after the other
  const sheets = useMemo(
    () =>
      sections.flatMap((section) =>
        Array.from({ length: pageCount(section) }, (_, index) => ({ section, index }))
      ),
    [sections]
  );
  // Fewer sheets after a choice: the last one left
  const shown = Math.min(page, Math.max(0, sheets.length - 1));
  const sheet = sheets[shown];
  const { library: pdf, error: pdfError } = usePrintLibrary(loadLibrary, open);
  // Only the sheet on the screen: a whole bazaar has more than a hundred
  const preview = useMemo(
    () =>
      pdf &&
      sheet &&
      pdf.previewPage(pdf.buildLabelSheets([labelPage(sheet.section, sheet.index)])),
    [pdf, sheet]
  );

  const setStart = (format: LabelFormat, value: string) =>
    setStartInputs((inputs) => ({ ...inputs, [format]: value }));
  const create = () =>
    run(async () => {
      const count = await pdf!.downloadLabels(client, sections, targetEvent);
      toast.success(t('labels.created', { count }));
      onCreated?.(count);
      onOpenChange(false);
    });

  return (
    <PrintFrame
      open={open}
      onOpenChange={onOpenChange}
      title={t('labels.title')}
      text={t('labels.text')}
      sheet={preview}
      pages={sheets.length}
      page={shown}
      onPageChange={setPage}
      overlay={
        sheet?.index === 0 && (
          <LabelPlaces
            format={sheet.section.format}
            startAt={sheet.section.startAt}
            onPick={(place) => setStart(sheet.section.format, String(place))}
          />
        )
      }
      hint={t('labels.scale')}
      error={current?.error ?? pdfError}
      empty={
        (ids.length === 0 || current?.sections?.length === 0) && (
          <Notice>{t('labels.nothing')}</Notice>
        )
      }
      busy={busy}
      onDownload={() => void create()}
    >
      {!selection && (
        <Select value={choice} onValueChange={setChosen}>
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

      {bazaar && resolveEventFeatures(bazaar.event).printHelp && (
        <PrintHelpSwitch eventId={bazaar.event._id} />
      )}

      {choosable && (
        <Tabs
          value={onlyMissing ? 'missing' : 'all'}
          onValueChange={(value) => {
            setPrintAll(value === 'all');
            setPage(0);
          }}
        >
          <TabsList className="w-full" aria-label={t('labels.which')}>
            <TabsTrigger value="missing">{t('labels.onlyMissing', { count: missing })}</TabsTrigger>
            <TabsTrigger value="all">{t('labels.all', { count: everything.length })}</TabsTrigger>
          </TabsList>
        </Tabs>
      )}

      {sections.length > 0 && (
        <div className="flex items-start gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
          <div className="min-w-0 flex-1 space-y-2">
            {sections.map((section) => (
              <div key={section.format}>
                <p className="font-medium">
                  {t('labels.summary', {
                    labels: t('labels.labelCount', { count: section.labels.length }),
                    pages: t('labels.pageCount', { count: pageCount(section) }),
                  })}
                </p>
                <p className="text-muted-foreground">
                  {t(section.format === 'small' ? 'labels.formatSmall' : 'labels.formatStandard', {
                    perPage: labelsPerPage(section.format),
                  })}
                </p>
              </div>
            ))}
          </div>
          {explanations.length > 0 && (
            <InfoTip>
              {explanations.map((text) => (
                <span key={text} className="block not-first:mt-2">
                  {text}
                </span>
              ))}
            </InfoTip>
          )}
        </div>
      )}

      {numbered && <Notice variant="warning">{t('labels.numbered')}</Notice>}
      {clash && <Notice variant="warning">{t('labels.clash')}</Notice>}

      {sections.map(({ format }) => (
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
            max={labelsPerPage(format)}
            className="max-w-24"
            value={startInputs[format] ?? '1'}
            onChange={(e) => setStart(format, e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            {t('labels.startAtHint', { perPage: labelsPerPage(format) })}
          </p>
        </div>
      ))}
    </PrintFrame>
  );
}
