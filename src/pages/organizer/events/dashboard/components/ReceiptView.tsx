import { Capacitor } from '@capacitor/core';
import { Banknote, CalendarDays, CreditCard, FileDown, Printer, UserRound } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { Crumb } from '../../../../../components/navigation/Breadcrumbs';
import { sellerPath } from '../../../../../lib/sellerPath';
import { toast } from 'sonner';
import { Button } from '../../../../../components/ui/button';
import { Notice } from '../../../../../components/ui/notice';
import { PageHeader } from '../../../../../components/ui/page-header';
import type { PurchaseReceipt } from '../../../../../lib/api/types';
import {
  boughtItems,
  downloadReceipt,
  paymentText,
  priceNote,
  receiptDate,
} from '../../../../../lib/receiptPdf';
import { cn, formatPrice } from '../../../../../lib/utils';

/** What the labels said in total, where the buyer paid less for something */
function labelTotal(receipt: PurchaseReceipt): number | undefined {
  const bought = boughtItems(receipt);
  if (!bought.some((item) => item.listPrice !== undefined)) return undefined;
  return bought.reduce((sum, item) => sum + (item.listPrice ?? item.amount), 0);
}

/** One purchase for the team, with the receipt for the buyer to print or save (#433). */
export function ReceiptView({
  eventId,
  receipt,
  trail,
}: {
  eventId: string;
  receipt: PurchaseReceipt;
  trail: Crumb[];
}) {
  const { t } = useTranslation('organizer');
  const bought = boughtItems(receipt);
  const before = labelTotal(receipt);
  const details = [
    { icon: CalendarDays, label: t('receipts.date'), value: receiptDate(receipt.soldAt) },
    {
      icon: receipt.paymentMethod === 'card' ? CreditCard : Banknote,
      label: t('receipts.payment'),
      value: paymentText(receipt),
    },
    ...(receipt.cashier
      ? [
          {
            icon: UserRound,
            label: t('receipts.soldBy'),
            value: receipt.cashierId ? (
              // Everything this cash desk sold
              <Link
                to={`/events/view/${eventId}/receipts?cashier=${receipt.cashierId}`}
                title={t('receipts.onlyCashier', { name: receipt.cashier })}
                className="text-primary underline-offset-4 hover:underline"
              >
                {receipt.cashier}
              </Link>
            ) : (
              receipt.cashier
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-6" data-testid="receipt">
      <PageHeader
        trail={trail}
        title={t('receipts.pageTitle', { number: receipt.number })}
        description={t('receipts.items', { count: bought.length || receipt.items.length })}
        actions={
          // Nothing left to give a receipt for once everything was undone
          bought.length > 0 && (
            <div className="flex shrink-0 gap-2">
              <Button
                variant="outline"
                className="flex-1 sm:flex-none"
                onClick={() =>
                  void downloadReceipt(receipt).catch(() => toast.error(t('receipts.pdfFailed')))
                }
              >
                <FileDown className="size-4" /> {t('receipts.pdf')}
              </Button>
              {/* The app's web view cannot print; the PDF goes through its share sheet */}
              {!Capacitor.isNativePlatform() && (
                <Button className="flex-1 sm:flex-none" onClick={() => window.print()}>
                  <Printer className="size-4" /> {t('receipts.print')}
                </Button>
              )}
            </div>
          )
        }
      />
      {receipt.unbooked.length > 0 && (
        <Notice variant="warning">
          {t('receipts.unbooked')}{' '}
          {receipt.unbooked
            .map((item) => `${item.title} (${formatPrice(item.amount)}\u00a0€)`)
            .join(', ')}
        </Notice>
      )}
      {receipt.single && <Notice>{t('receipts.single')}</Notice>}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <ul className="divide-y rounded-xl border bg-card shadow-xs">
          {receipt.items.map((item, index) => (
            <ReceiptItem key={index} eventId={eventId} item={item} />
          ))}
        </ul>
        <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
          <div className="space-y-1 bg-primary/[0.06] p-5 dark:bg-primary/10">
            {before !== undefined && before > receipt.total && (
              <dl className="space-y-1 pb-2 text-sm text-muted-foreground tabular-nums">
                <div className="flex justify-between gap-4">
                  <dt>{t('receipts.listTotal')}</dt>
                  <dd>{formatPrice(before)} €</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt>{t('receipts.reduction')}</dt>
                  <dd>−{formatPrice(before - receipt.total)} €</dd>
                </div>
              </dl>
            )}
            <p className="flex items-baseline justify-between gap-4">
              <span className="font-semibold">{t('receipts.total')}</span>
              <span className="whitespace-nowrap font-display text-3xl font-extrabold tabular-nums">
                {formatPrice(receipt.total)} €
              </span>
            </p>
          </div>
          <dl className="space-y-4 border-t p-5 text-sm">
            {details.map(({ icon: Icon, label, value }) => (
              <div key={label} className="flex items-start gap-3">
                <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="font-medium wrap-anywhere">{value}</dd>
                </div>
              </div>
            ))}
          </dl>
        </section>
      </div>
      {bought.length > 0 && createPortal(<ReceiptPrint receipt={receipt} />, document.body)}
    </div>
  );
}

function ReceiptItem({
  eventId,
  item,
}: {
  eventId: string;
  item: PurchaseReceipt['items'][number];
}) {
  const { t } = useTranslation('organizer');
  const cancelled = item.cancelledAt !== undefined;
  return (
    <li className="flex items-start justify-between gap-4 px-5 py-4">
      <span className="min-w-0 space-y-1">
        <span
          className={cn(
            'block wrap-anywhere',
            cancelled ? 'text-muted-foreground line-through' : 'font-medium'
          )}
        >
          {/* While the item still exists: its page at this bazaar */}
          {item.productId ? (
            <Link
              to={`/products/view/${item.productId}`}
              state={{ eventId }}
              className="text-primary underline-offset-4 hover:underline"
            >
              {item.title}
            </Link>
          ) : (
            item.title
          )}
        </span>
        <span className="block text-sm text-muted-foreground">
          {item.sellerNumber !== undefined && (
            <>
              {item.sellerId ? (
                <Link
                  to={sellerPath(eventId, item.sellerId)}
                  className="underline decoration-dotted underline-offset-4 hover:text-primary"
                >
                  {t('receipts.sellerNumber', { number: item.sellerNumber })}
                </Link>
              ) : (
                t('receipts.sellerNumber', { number: item.sellerNumber })
              )}
            </>
          )}
          {[
            // A separator after the number, only when something follows
            item.sellerNumber !== undefined && '',
            priceNote(item),
            item.directSale && t('receipts.direct'),
            cancelled && t('receipts.cancelled', { time: receiptDate(item.cancelledAt!) }),
          ]
            .filter((part) => part !== false && part !== undefined)
            .join(' · ')}
        </span>
      </span>
      <span
        className={cn(
          'shrink-0 whitespace-nowrap font-semibold tabular-nums',
          cancelled && 'font-normal text-muted-foreground line-through'
        )}
      >
        {formatPrice(item.amount)} €
      </span>
    </li>
  );
}

/**
 * The buyer's receipt on paper, the only thing printed (`print-only` in index.css); narrow
 * enough for a receipt printer. Like the PDF without what only the team needs.
 */
function ReceiptPrint({ receipt }: { receipt: PurchaseReceipt }) {
  const { t } = useTranslation('organizer');
  const row = 'flex justify-between gap-4';
  return (
    <div
      className="print-only mx-auto max-w-sm text-sm text-black"
      aria-hidden
      data-testid="receipt-print"
    >
      <div className="text-center">
        <p className="text-lg font-bold leading-tight">{receipt.eventTitle}</p>
        <p>{receipt.eventPlace}</p>
      </div>
      <div className="mt-4 border-y border-dashed border-black py-2">
        <p className={row}>
          <span className="font-bold">{t('receipts.receipt')}</span>
          <span className="font-bold">{receipt.number}</span>
        </p>
        <p className={row}>
          <span>{receiptDate(receipt.soldAt)}</span>
          <span>{paymentText(receipt)}</span>
        </p>
      </div>
      <ul className="py-2">
        {boughtItems(receipt).map((item, index) => (
          <li key={index} className={cn(row, 'break-inside-avoid py-1')}>
            <span className="min-w-0 wrap-anywhere">
              {item.title}
              {priceNote(item) && <span className="block text-xs">{priceNote(item)}</span>}
            </span>
            <span className="whitespace-nowrap tabular-nums">{formatPrice(item.amount)} €</span>
          </li>
        ))}
      </ul>
      <p className={cn(row, 'border-t-2 border-black pt-2 text-lg font-bold')}>
        <span>{t('receipts.total')}</span>
        <span className="whitespace-nowrap tabular-nums">{formatPrice(receipt.total)} €</span>
      </p>
      <p className="mt-6 text-center text-xs">{t('receipts.footnote')}</p>
    </div>
  );
}
