import { useLocation } from 'react-router-dom';

/**
 * The secret of a link from a mail or a pickup pass (`/slot#…`), empty without one. Behind the
 * `#` it never reaches a server log or another site (backend/src/modules/guest_access.rs).
 */
export const useLinkToken = (): string => useLocation().hash.slice(1);
