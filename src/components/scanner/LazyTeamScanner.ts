import { lazyDialog } from '../../lib/lazyPage';

/** The scanner in the header and the tab bar, which visitors have too: loads when opened. */
export const TeamScanner = lazyDialog(() => import('./TeamScanner'), 'TeamScanner');
