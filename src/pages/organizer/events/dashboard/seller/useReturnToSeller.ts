import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useChange } from '../../../../../hooks/useChange';
import { api } from '../../../../../lib/api/functions';
import { useMutation } from '../../../../../lib/api/react';
import type { Id } from '../../../../../lib/api/types';

/** Hands everything unsold over to a seller who is here; `donated` stays at the bazaar. */
export function useReturnToSeller(eventId: Id<'events'>, sellerId: Id<'users'>) {
  const { t } = useTranslation('organizer');
  const returnToSeller = useMutation(api.eventProducts.returnToSeller);
  const { run, busy } = useChange();
  const giveBack = (donated: string[]) =>
    run(async () => {
      const { returned } = await returnToSeller({
        eventId,
        sellerId,
        ...(donated.length > 0 && { donatedProductIds: donated as Id<'products'>[] }),
      });
      toast.success(t('products.leftoversReturned', { count: returned }));
    });
  return { giveBack, busy };
}
