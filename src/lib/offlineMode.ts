import { Capacitor } from '@capacitor/core';
import { useEffect, useState } from 'react';
import { ApiError } from './api/client';
import { useConnected } from './api/react';

/** Turns the offline features on in the browser, for tests and trying them out */
export const OFFLINE_FLAG_KEY = 'bazarpro:offline-checkout';

/**
 * Whether this device works offline: the app keeps the answers of the backend and the
 * cash desk and intake queue what they do. The browser cannot even load the page without
 * internet, so it only does with the test flag.
 */
export function isOfflineAvailable(): boolean {
  if (Capacitor.isNativePlatform()) return true;
  try {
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
  return disconnected;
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
