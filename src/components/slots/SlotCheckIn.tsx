import { useEffect, useState } from 'react';
import { ScanLine } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useApiClient } from '../../lib/api/react';
import type { Id } from '../../lib/api/types';
import { sellerOfId } from '../../lib/checkInCode';
import { slotCodeOf } from '../../shared/timeSlots';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogTitle } from '../ui/dialog';
import { QRCodeScanner } from '../ui/QRCodeScanner';
import { SearchInput } from '../ui/search-input';
import { FoundBookings, type BookingSearch } from './FoundBookings';

const TYPING_PAUSE_MS = 250;

/** At the door: finds a booking by code, name, seller number or a scanned QR code. */
export function SlotCheckIn({
  eventId,
  directSale,
}: {
  eventId: Id<'events'>;
  directSale: boolean;
}) {
  const { t } = useTranslation('organizer', { keyPrefix: 'slots' });
  const client = useApiClient();
  const [text, setText] = useState('');
  const [search, setSearch] = useState<BookingSearch | null>(null);
  const [scanning, setScanning] = useState(false);

  // Asks once the helper stops typing, not for every letter
  useEffect(() => {
    const typed = text.trim();
    if (!typed) return;
    const timer = setTimeout(() => setSearch({ text: typed }), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [text]);

  const type = (value: string) => {
    setText(value);
    // Also takes away what a scan found
    if (!value.trim() || !text) setSearch(null);
  };

  const scanned = async (value: string) => {
    setScanning(false);
    setText('');
    const seller = await sellerOfId(client, eventId, value.trim());
    if (seller === 'unknown') {
      toast.error(t('scanOffline'));
    } else if (seller) {
      setSearch({ sellerId: seller.id });
    } else {
      setSearch({ text: (slotCodeOf(value.trim()) ?? value.trim()).slice(0, 100) });
    }
  };

  return (
    <section
      aria-labelledby="slot-check-in"
      className="rounded-xl border bg-card p-4 shadow-xs sm:p-5"
    >
      <h2 id="slot-check-in" className="text-lg font-semibold">
        {t('checkIn')}
      </h2>
      <div className="mt-3 flex gap-2">
        <SearchInput
          className="min-w-0 flex-1"
          aria-label={t('find')}
          placeholder={t('find')}
          autoComplete="off"
          maxLength={100}
          value={text}
          onChange={(e) => type(e.target.value)}
        />
        <Button aria-label={t('scan')} title={t('scan')} onClick={() => setScanning(true)}>
          <ScanLine />
          <span className="max-sm:hidden">{t('scan')}</span>
        </Button>
      </div>
      <div aria-live="polite">
        {search && (
          <div className="mt-3">
            <FoundBookings eventId={eventId} search={search} directSale={directSale} />
          </div>
        )}
      </div>
      <Dialog open={scanning} onOpenChange={setScanning}>
        <DialogContent aria-describedby={undefined} className="sm:max-w-md">
          <DialogTitle>{t('scanTitle')}</DialogTitle>
          {scanning && <QRCodeScanner compact onScanSuccess={(value) => void scanned(value)} />}
        </DialogContent>
      </Dialog>
    </section>
  );
}
