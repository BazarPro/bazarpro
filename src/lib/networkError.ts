/** fetch without answer: "Failed to fetch" (Chrome), "NetworkError …" (Firefox), "Load failed" (Safari) */
const NETWORK_MESSAGE = /failed to fetch|networkerror|load failed|network request failed/i;

/**
 * A call that got no answer at all: no connection, or it timed out. On its own, so that
 * lib/errors needs neither the client nor Capacitor (marketing site).
 */
export function isNetworkError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'AbortError') return true;
  return error instanceof TypeError && NETWORK_MESSAGE.test(error.message);
}
