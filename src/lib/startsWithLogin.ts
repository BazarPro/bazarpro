import { isOfflineAvailable } from './offlineMode';
import { runtimeConfig } from './runtimeConfig';

/**
 * The installed app starts with the login: its landing page is on another domain, which
 * would leave the app for the browser.
 */
export function startsWithLogin(): boolean {
  return !!runtimeConfig.marketingUrl && isOfflineAvailable();
}
