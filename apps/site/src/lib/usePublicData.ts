import { useEffect, useState } from 'react';
import { publicQuery } from '@app/lib/api/publicApi';
import type { FunctionReference, FunctionReturnType } from '@app/lib/api/types';
import { API_URL } from './config';

/** Tries before an island gives up: a short hiccup should not cost the list */
const ATTEMPTS = 3;
const RETRY_MS = 2000;

export interface PublicData<Value> {
  /** undefined while loading or after failing */
  data: Value | undefined;
  /** No answer after all attempts: the island offers another way */
  failed: boolean;
}

/**
 * A public query of the app's backend, once per change of its arguments (no live
 * updates). Loads in the browser only: the build renders the loading state, so the static
 * page never shows bazaars of the day it was built.
 */
export function usePublicData<Query extends FunctionReference<'query'>>(
  query: Query,
  args: Query['_args'] | 'skip'
): PublicData<FunctionReturnType<Query>> {
  const key = args === 'skip' ? null : JSON.stringify(args);
  const [state, setState] = useState<
    { key: string | null } & PublicData<FunctionReturnType<Query>>
  >({ key: null, data: undefined, failed: false });

  useEffect(() => {
    if (key === null) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = (attempt: number) => {
      publicQuery(API_URL, query, JSON.parse(key) as Query['_args'], abort.signal).then(
        (data) => {
          // A late answer to arguments no longer asked would replace the current one
          if (!abort.signal.aborted) setState({ key, data, failed: false });
        },
        () => {
          if (abort.signal.aborted) return;
          if (attempt + 1 < ATTEMPTS) timer = setTimeout(() => load(attempt + 1), RETRY_MS);
          else setState({ key, data: undefined, failed: true });
        }
      );
    };
    load(0);
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
    // The query is a fixed reference per call site; the arguments count by value
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Answers to other arguments (the toggle for past bazaars) do not count as current
  return state.key === key
    ? { data: state.data, failed: state.failed }
    : { data: undefined, failed: false };
}
