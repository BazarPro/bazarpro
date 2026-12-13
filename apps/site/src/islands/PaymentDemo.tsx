import { CardPaymentScene } from '@app/pages/public/landing/components/demo/CardPaymentScene';
import type { Locale } from '@app/shared/constants';
import { IslandRoot } from './IslandRoot';
export const NAMESPACES = ['common', 'landing', 'organizer'] as const;
export default function PaymentDemo({ locale }: { locale: Locale }) {
  return (
    <IslandRoot locale={locale} namespaces={NAMESPACES}>
      <CardPaymentScene />
    </IslandRoot>
  );
}
