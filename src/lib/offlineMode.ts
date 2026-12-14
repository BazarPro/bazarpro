import { Capacitor } from '@capacitor/core';
import { useEffect, useState } from 'react';
import { ApiError } from './api/client';
import { useConnected } from './api/react';

/** Turns the offline features on in the browser, for tests and trying them out */
export const OFFLINE_FLAG_KEY = 'bazarpro:offline-checkout';

// Keep bazaar data on installed devices only. Ordinary tabs may be shared computers.
export function isOfflineAvailable(): boolean {
  if (Capacitor.isNativePlatform()) return true;
  try {
    if (
      'serviceWorker' in navigator &&
      (window.matchMedia?.('(display-mode: standalone)').matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone)
    )
      return true;
    return localStorage.getItem(OFFLINE_FLAG_KEY) === '1';
  } catch {
    return false;
  }
}

/** The connection must be gone this long to count as offline: a short drop is no outage */
export const OFFLINE_AFTER_MS = 2000;

/** Whether the connection to the backend has been gone for a moment. */
export function useDisconnected(): boolean {
  const connected = useConnected();
  const [disconnected, setDisconnected] = useState(false);
  useEffect(() => {
    if (connected) {
      setDisconnected(false);
      return;
    }
    const timer = setTimeout(() => setDisconnected(true), OFFLINE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [connected]);
  return !connected && (disconnected || navigator.onLine === false);
}

export { isNetworkError } from './networkError';

/**
 * An answer of the backend that trying again will not change: the queue waits for the
 * team instead of being sent every few seconds. Not 408/429 or server errors, which pass.
 */
export function isPermanentRefusal(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    error.status >= 400 &&
    error.status < 500 &&
    error.status !== 408 &&
    error.status !== 429
  );
}
