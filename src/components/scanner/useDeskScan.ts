import { useLocation, useNavigate } from 'react-router-dom';

/** Pages with a scanner of their own; below them the sellers at that desk */
const DESK = /^(\/events\/view\/[^/]+\/(?:intake|settle|checkout))(?:\/|$)/;

/**
 * "Scannen" in the tab bar and the header: at a desk it opens the scanner of that desk, so a
 * seller's ID leads to their intake or settlement. Undefined elsewhere: the team's scanner.
 */
export function useDeskScan(): (() => void) | undefined {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const desk = pathname.includes('/checkout/training') ? undefined : DESK.exec(pathname)?.[1];
  if (!desk) return undefined;
  return () => void navigate(desk, { state: { scan: true }, replace: pathname === desk });
}
