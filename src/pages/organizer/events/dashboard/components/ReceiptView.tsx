import { Capacitor } from '@capacitor/core';
import { FileDown, Printer } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '../../../../../components/ui/button';
import { Card, CardContent } from '../../../../../components/ui/card';
import { Notice } from '../../../../../components/ui/notice';
import type { PurchaseReceipt } from '../../../../../lib/api/types';
import {
  boughtItems,
  downloadReceipt,
  paymentText,
  priceNote,
  receiptDate,
} from '../../../../../lib/receiptPdf';
import { cn, formatPrice } from '../../../../../lib/utils';

/** One purchase for the team, with the receipt for the buyer to print or save (#433). */
export function ReceiptView({ receipt }: { receipt: PurchaseReceipt }) {
  const { t } = useTranslation('organizer');
  const bought = boughtItems(receipt);
  const details = [
    [t('receipts.date'), receiptDate(receipt.soldAt)],
    [t('receipts.payment'), paymentText(receipt)],
    ...(receipt.cashier ? [[t('receipts.soldBy'), receipt.cashier]] : []),
  ];

  return (
    <div className="max-w-2xl space-y-4" data-testid="receipt">
      {receipt.unbooked.length > 0 && (
        <Notice variant="warning">
          {t('receipts.unbooked')}{' '}
          {receipt.unbooked
            .map((item) => `${item.title} (${formatPrice(item.amount)}\u00a0€)`)
            .join(', ')}
        </Notice>
      )}
      {receipt.single && <Notice>{t('receipts.single')}</Notice>}
      <Card>
        <CardContent className="space-y-5 pt-6">
          <div>
            <p className="text-sm text-muted-foreground">{t('receipts.number')}</p>
            <h1 className="text-2xl font-semibold tabular-nums tracking-tight sm:text-3xl">
              {receipt.number}
            </h1>
          </div>
          <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
            {details.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4 sm:block">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="text-right font-medium wrap-anywhere sm:text-left">{value}</dd>
              </div>
            ))}
          </dl>
          <div>
            <ul className="divide-y border-y">
              {receipt.items.map((item, index) => {
                const cancelled = item.cancelledAt !== undefined;
                return (
                  <li key={index} className="flex items-baseline justify-between gap-4 py-3">
                    <span className="min-w-0">
                      <span
                        className={cn(
                          'wrap-anywhere',
                          cancelled ? 'text-muted-foreground line-through' : 'font-medium'
                        )}
                      >
                        {item.title}
                      </span>
                      <span className="block text-sm text-muted-foreground">
                        {[
                          priceNote(item),
                          item.sellerNumber !== undefined &&
                            t('receipts.sellerNumber', { number: item.sellerNumber }),
                          item.directSale && t('receipts.direct'),
                          cancelled &&
                            t('receipts.cancelled', { time: receiptDate(item.cancelledAt!) }),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </span>
                    <span
                      className={cn(
                        'shrink-0 whitespace-nowrap tabular-nums',
                        cancelled && 'text-muted-foreground line-through'
                      )}
                    >
                      {formatPrice(item.amount)} €
                    </span>
                  </li>
                );
              })}
            </ul>
            <p className="flex justify-between gap-4 pt-3 text-lg font-semibold">
              <span>{t('receipts.total')}</span>
              <span className="whitespace-nowrap tabular-nums">{formatPrice(receipt.total)} €</span>
            </p>
          </div>
          {/* Nothing left to give a receipt for once everything was undone */}
          {bought.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {/* The app's web view cannot print; the PDF goes through its share sheet */}
              {!Capacitor.isNativePlatform() && (
                <Button className="flex-1 sm:flex-none" onClick={() => window.print()}>
                  <Printer className="size-4" /> {t('receipts.print')}
                </Button>
              )}
              <Button
                variant="outline"
                className="flex-1 sm:flex-none"
                onClick={() =>
                  void downloadReceipt(receipt).catch(() => toast.error(t('receipts.pdfFailed')))
                }
              >
                <FileDown className="size-4" /> {t('receipts.pdf')}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
      {bought.length > 0 && createPortal(<ReceiptPrint receipt={receipt} />, document.body)}
    </div>
  );
}

/**
 * The buyer's receipt on paper, the only thing printed (`print-only` in index.css); narrow
 * enough for a receipt printer. Like the PDF without what only the team needs.
 */
function ReceiptPrint({ receipt }: { receipt: PurchaseReceipt }) {
  const { t } = useTranslation('organizer');
  return (
    <div className="print-only max-w-lg text-sm text-black" aria-hidden data-testid="receipt-print">
      <p className="text-xl font-bold">{t('receipts.receipt')}</p>
      <p className="mt-2 font-semibold">{receipt.eventTitle}</p>
      <p>{receipt.eventPlace}</p>
      <p className="mt-3">
        {t('receipts.number')}: {receipt.number}
        <br />
        {t('receipts.date')}: {receiptDate(receipt.soldAt)}
        <br />
        {t('receipts.payment')}: {paymentText(receipt)}
      </p>
      <ul className="my-3 border-y border-black py-1">
        {boughtItems(receipt).map((item, index) => (
          <li key={index} className="flex justify-between gap-4 break-inside-avoid py-1">
            <span className="min-w-0 wrap-anywhere">
              {item.title}
              {priceNote(item) && <span className="block text-xs">{priceNote(item)}</span>}
            </span>
            <span className="whitespace-nowrap">{formatPrice(item.amount)} €</span>
          </li>
        ))}
      </ul>
      <p className="flex justify-between gap-4 text-base font-bold">
        <span>{t('receipts.total')}</span>
        <span className="whitespace-nowrap">{formatPrice(receipt.total)} €</span>
      </p>
      <p className="mt-4 text-xs">{t('receipts.footnote')}</p>
    </div>
  );
}
