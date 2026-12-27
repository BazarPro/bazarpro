import { useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  CircleAlert,
  CircleCheck,
  PackageOpen,
  Printer,
  ScanLine,
  Undo2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { LabelPrintDialog } from '../../../components/products/LabelPrintDialog';
import { Notice } from '../../../components/ui/notice';
import { Button } from '../../../components/ui/button';
import { EmptyState } from '../../../components/ui/empty-state';
import { Input } from '../../../components/ui/input';
import { Label } from '../../../components/ui/label';
import { PageSkeleton } from '../../../components/ui/loading';
import { NativeSelect } from '../../../components/ui/native-select';
import { PageHeader } from '../../../components/ui/page-header';
import { QRCodeScanner } from '../../../components/ui/QRCodeScanner';
import { useItemPlaces } from '../../../hooks/useItemPlaces';
import { labelMissing } from '../../../hooks/useMyProductsFilters';
import { api } from '../../../lib/api/functions';
import { useApiClient, useMutation, useQuery } from '../../../lib/api/react';
import type { Id } from '../../../lib/api/types';
import { productIdFromCode } from '../../../lib/checkout';
import { getUserFacingErrorMessage } from '../../../lib/errors';
import { findProductsToComplete, type ProductToComplete } from '../../../lib/productCompletion';
import { formatItemPrice } from '../../../lib/productDisplay';
import { leftFromLast, takeAlongState } from '../../../lib/takeAlong';
import { uploadImages } from '../../../lib/uploadImages';
import { getItemRegistrationState, resolveEventFeatures } from '../../../shared/eventFeatures';
import { CompleteProductsDialog } from './components/CompleteProductsDialog';

/** The same label stays in front of the camera for a moment */
const REPEAT_SCAN_MS = 2500;

interface Scanned {
  id: string;
  /** Unknown: a label of somebody else, or no label at all */
  title?: string;
  price?: number;
  result: 'added' | 'there' | 'sold' | 'donated' | 'category' | 'incomplete' | 'unknown' | 'failed';
  /** What the server said */
  error?: string;
}

/** What is left of the seller's own limits at the bazaar (#426); nothing without limits. */
function PlacesLeft({ eventId }: { eventId: string }) {
  const { texts } = useItemPlaces(eventId);
  if (texts.length === 0) return null;
  return (
    <p className="text-sm text-muted-foreground" aria-live="polite">
      {texts.join(' · ')}
    </p>
  );
}

/**
 * Items left over from an earlier bazaar go to the next one by scanning their old labels, or
 * all at once (#377). Nothing is typed again: the label leads to the item in the account.
 */
export function TakeAlongPage() {
  const { t } = useTranslation(['seller', 'product']);
  const client = useApiClient();
  const [params, setParams] = useSearchParams();
  const products = useQuery(api.products.getMyProducts);
  const events = useQuery(api.events.getMyRegisteredEvents, { includePast: true });
  const categories = useQuery(api.categories.getAllCategories);
  const add = useMutation(api.eventProducts.addProductToEvent);
  const remove = useMutation(api.eventProducts.removeProductFromEvent);
  const addImages = useMutation(api.products.addProductImages);
  const addAttributes = useMutation(api.products.addProductAttributes);
  const generateUploadUrl = useMutation(api.products.generateUploadUrl);
  const [scanned, setScanned] = useState<Scanned[]>([]);
  const [code, setCode] = useState('');
  const [adding, setAdding] = useState(false);
  const [completion, setCompletion] = useState<ProductToComplete[] | null>(null);
  const [printing, setPrinting] = useState(false);
  const last = useRef<{ code: string; at: number } | null>(null);

  const now = Date.now();
  const targets = useMemo(
    () =>
      (events ?? [])
        .filter((event) => event.endDate >= Date.now())
        .sort((a, b) => a.startDate - b.startDate),
    [events]
  );
  const target =
    targets.find((event) => event._id === params.get('event')) ??
    // Else the next one that still takes items
    targets.find((event) => getItemRegistrationState(event, now).open) ??
    targets[0];

  if (!products || !events || !categories) return <PageSkeleton />;

  if (!target) {
    return (
      <div className="page-narrow space-y-6">
        <PageHeader
          trail={[{ label: t('menu.myProducts', { ns: 'common' }), to: '/my-products' }]}
          title={t('takeAlong.title')}
        />
        <EmptyState
          icon={PackageOpen}
          title={t('takeAlong.noEvent')}
          text={t('takeAlong.noEventText')}
        >
          <Button asChild>
            <Link to="/browse-events">{t('takeAlong.findEvent')}</Link>
          </Button>
        </EmptyState>
      </div>
    );
  }

  type Item = (typeof products)[number];
  const open = getItemRegistrationState(target, now).open;
  const left = leftFromLast(products, events, target, categories, now);
  const taken = new Set(scanned.filter((s) => s.result === 'added').map((s) => s.id));
  // Taken along, but its label was never printed or is out of date
  const withoutLabel = products
    .filter((product) => taken.has(product._id) && labelMissing(product))
    .map((product) => product._id);

  const report = (entry: Scanned) =>
    setScanned((current) => [entry, ...current.filter((other) => other.id !== entry.id)]);

  const take = async (product: Item): Promise<Scanned> => {
    const entry = { id: product._id, title: product.title, price: product.price };
    const state = takeAlongState(product, target, categories);
    // Taken along a moment ago: it stays that, not "already there"
    if (state === 'there') return { ...entry, result: taken.has(product._id) ? 'added' : 'there' };
    if (state !== 'ready') return { ...entry, result: state };
    try {
      await add({ eventId: target._id, productId: product._id, status: 'announced' });
      return { ...entry, result: 'added' };
    } catch (error) {
      return { ...entry, result: 'failed', error: getUserFacingErrorMessage(error) };
    }
  };

  const scan = async (value: string) => {
    const text = value.trim();
    const at = Date.now();
    if (!text || (last.current?.code === text && at - last.current.at < REPEAT_SCAN_MS)) return;
    last.current = { code: text, at };
    const id = productIdFromCode(text);
    const product = products.find((candidate) => candidate._id === id);
    report(product ? await take(product) : { id: id ?? text, result: 'unknown' });
  };

  const takeAll = async (items: Item[]) => {
    setAdding(true);
    // One after the other: each checks the places left at the bazaar
    for (const item of items) report(await take(item));
    setAdding(false);
  };

  const undo = async (entry: Scanned) => {
    try {
      await remove({ eventId: target._id, productId: entry.id as Id<'products'> });
      setScanned((current) => current.filter((other) => other.id !== entry.id));
    } catch (error) {
      toast.error(getUserFacingErrorMessage(error));
    }
  };

  const incomplete = scanned.filter((entry) => entry.result === 'incomplete');
  const complete = () =>
    setCompletion(
      findProductsToComplete(
        products.filter((product) => incomplete.some((entry) => entry.id === product._id)),
        [target],
        categories
      )
    );

  const submit = (event: FormEvent) => {
    event.preventDefault();
    last.current = null;
    void scan(code);
    setCode('');
  };

  return (
    <div className="page-narrow space-y-6 pb-20">
      <PageHeader
        trail={[{ label: t('menu.myProducts', { ns: 'common' }), to: '/my-products' }]}
        title={t('takeAlong.title')}
        description={t('takeAlong.text')}
        actions={
          taken.size > 0 && (
            <Button asChild>
              <Link to="/my-products" state={{ filterEvent: target._id }}>
                {t('takeAlong.done')}
              </Link>
            </Button>
          )
        }
      />

      {targets.length > 1 ? (
        <div className="space-y-1.5">
          <Label htmlFor="take-along-event">{t('takeAlong.event')}</Label>
          <NativeSelect
            id="take-along-event"
            value={target._id}
            onChange={(event) => {
              setScanned([]);
              setParams({ event: event.target.value }, { replace: true });
            }}
          >
            {targets.map((event) => (
              <option key={event._id} value={event._id}>
                {getItemRegistrationState(event, now).open
                  ? event.title
                  : t('takeAlong.closedOption', { event: event.title })}
              </option>
            ))}
          </NativeSelect>
        </div>
      ) : (
        <p className="text-sm">
          <span className="text-muted-foreground">{t('takeAlong.event')}: </span>
          <span className="font-medium">{target.title}</span>
        </p>
      )}

      {!open ? (
        <EmptyState
          icon={CircleAlert}
          title={t('takeAlong.closed', { event: target.title })}
          text={t('takeAlong.closedText')}
        />
      ) : (
        <>
          {left && (
            <Notice
              icon={PackageOpen}
              title={t('takeAlong.left', { count: left.products.length, event: left.event.title })}
              action={
                <Button
                  variant="outline"
                  loading={adding}
                  disabled={adding}
                  onClick={() => void takeAll(left.products)}
                >
                  {t('takeAlong.takeAll', { count: left.products.length })}
                </Button>
              }
            >
              {t('takeAlong.leftText', { count: left.products.length })}
            </Notice>
          )}

          <PlacesLeft eventId={target._id} />

          <section aria-label={t('takeAlong.scan')} className="space-y-3">
            <QRCodeScanner onScanSuccess={(value) => void scan(value)} compact />
            <form onSubmit={submit} className="flex gap-2">
              <Input
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder={t('takeAlong.manual')}
                aria-label={t('takeAlong.manual')}
              />
              <Button
                type="submit"
                variant="secondary"
                size="icon"
                className="shrink-0"
                aria-label={t('takeAlong.add')}
              >
                <ArrowRight className="h-4 w-4" />
              </Button>
            </form>
          </section>

          {incomplete.length > 0 && (
            <Notice
              icon={CircleAlert}
              title={t('takeAlong.incomplete', { count: incomplete.length })}
              action={<Button onClick={complete}>{t('takeAlong.complete')}</Button>}
            >
              {t('takeAlong.incompleteText', { event: target.title })}
            </Notice>
          )}
          {withoutLabel.length > 0 && (
            <Notice
              icon={Printer}
              title={t('takeAlong.labels', { count: withoutLabel.length })}
              action={
                <Button variant="outline" onClick={() => setPrinting(true)}>
                  {t('takeAlong.print')}
                </Button>
              }
            >
              {resolveEventFeatures(target).labelMark === 'sellerNumber'
                ? t('takeAlong.labelsNumbered', { event: target.title })
                : t('takeAlong.labelsText')}
            </Notice>
          )}

          <section className="space-y-3" aria-live="polite">
            <h2 className="text-sm font-semibold">{t('takeAlong.taken', { count: taken.size })}</h2>
            {scanned.length === 0 ? (
              <EmptyState icon={ScanLine} title={t('takeAlong.empty')} />
            ) : (
              <ul className="divide-y rounded-xl border bg-card shadow-xs">
                {scanned.map((entry) => {
                  const good = entry.result === 'added' || entry.result === 'there';
                  const Icon = good ? CircleCheck : CircleAlert;
                  return (
                    <li key={entry.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                      <Icon
                        aria-hidden
                        className={
                          good
                            ? 'size-5 shrink-0 text-success-soft-foreground'
                            : 'size-5 shrink-0 text-warning-soft-foreground'
                        }
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">
                          {entry.title ?? t('takeAlong.notYours')}
                        </span>
                        <span className="block text-muted-foreground">
                          {entry.error ?? t(`takeAlong.result.${entry.result as 'added'}`)}
                        </span>
                      </span>
                      {entry.price !== undefined && (
                        <span className="shrink-0 tabular-nums">
                          {entry.price === 0
                            ? t('price.free', { ns: 'product' })
                            : formatItemPrice(entry.price)}
                        </span>
                      )}
                      {entry.result === 'added' && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="shrink-0 text-muted-foreground"
                          title={t('takeAlong.undo')}
                          aria-label={t('takeAlong.undoName', { title: entry.title })}
                          onClick={() => void undo(entry)}
                        >
                          <Undo2 className="h-4 w-4" />
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}

      {completion && (
        <CompleteProductsDialog
          items={completion}
          onSave={async (productId, { files, attributes }) => {
            if (Object.keys(attributes).length > 0) await addAttributes({ productId, attributes });
            if (files.length > 0) {
              const images = await uploadImages(client, files, generateUploadUrl);
              await addImages({ productId, images });
            }
          }}
          onFinish={async (skipped) => {
            const done = completion.filter(({ product }) => !skipped.includes(product._id));
            setCompletion(null);
            // Complete now: the server decides, the copy here may still be the old one
            for (const { product } of done) {
              const entry = { id: product._id, title: product.title, price: product.price };
              try {
                await add({ eventId: target._id, productId: product._id, status: 'announced' });
                report({ ...entry, result: 'added' });
              } catch (error) {
                report({ ...entry, result: 'failed', error: getUserFacingErrorMessage(error) });
              }
            }
          }}
          onCancel={() => setCompletion(null)}
        />
      )}
      <LabelPrintDialog
        open={printing}
        onOpenChange={setPrinting}
        selection={withoutLabel}
        eventId={target._id}
      />
    </div>
  );
}
