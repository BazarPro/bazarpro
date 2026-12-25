import type { TFunction } from 'i18next';

/**
 * "1 Verkäufer, 2 Helfer", or only the sellers without helpers. Counted apart (#479): who
 * helps and also sells is in both numbers.
 */
export function headcount(t: TFunction<'organizer'>, sellers: number, helpers: number): string {
  const sellersText = t('team.sellers', { count: sellers });
  return helpers > 0
    ? t('team.both', { sellers: sellersText, helpers: t('team.helpers', { count: helpers }) })
    : sellersText;
}
