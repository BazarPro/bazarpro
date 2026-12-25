import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { SELLER_PARAM } from '../../../lib/overlayParams';

type State = { sellerOpenedHere?: boolean } | null;

/**
 * The seller whose details are open, in the address: `?seller=<id>` on the seller list. Other
 * pages link to it. Opening adds a step to the history, so the back button of a phone closes
 * the details, and the list below stays as it was.
 */
export function useSellerParam() {
  const location = useLocation();
  const navigate = useNavigate();
  const sellerId = new URLSearchParams(location.search).get(SELLER_PARAM);
  const openedHere = !!(location.state as State)?.sellerOpenedHere;

  const open = useCallback(
    (id: string) => {
      const params = new URLSearchParams(location.search);
      const replace = params.has(SELLER_PARAM);
      params.set(SELLER_PARAM, id);
      void navigate(
        { search: params.toString() },
        // Another seller while one is open: still one step back to the list
        {
          replace,
          state: { ...(location.state as State), sellerOpenedHere: !replace || openedHere },
        }
      );
    },
    [location.search, location.state, navigate, openedHere]
  );

  const close = useCallback(() => {
    // Opened by a link: nothing to go back to here
    if (openedHere) return void navigate(-1);
    const params = new URLSearchParams(location.search);
    params.delete(SELLER_PARAM);
    void navigate({ search: params.toString() }, { replace: true, state: location.state });
  }, [location.search, location.state, navigate, openedHere]);

  return { sellerId, open, close };
}
