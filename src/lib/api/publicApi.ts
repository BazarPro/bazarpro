import { readError } from './apiError';
import { getFunctionName } from './functions';
import type { FunctionReference, FunctionReturnType } from './types';

/**
 * Public queries and mutations over plain HTTP, for pages without the app's client
 * (./client.ts): the marketing site (apps/site) asks the backend of the app for the
 * upcoming bazaars and sends the contact form. Without the session cookie, so the backend
 * only needs to allow the site's origin (APP_ORIGINS), and without live updates.
 */
async function call(baseUrl: string, path: string, args: unknown, signal?: AbortSignal) {
  const response = await fetch(`${baseUrl.replace(/\/+$/, '')}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'omit',
    body: JSON.stringify(args ?? {}),
    signal,
  });
  if (!response.ok) throw await readError(response);
  return ((await response.json()) as { value: unknown }).value;
}

export function publicQuery<Query extends FunctionReference<'query'>>(
  baseUrl: string,
  query: Query,
  args: Query['_args'],
  signal?: AbortSignal
): Promise<FunctionReturnType<Query>> {
  return call(baseUrl, `/api/query/${getFunctionName(query)}`, args, signal) as never;
}

export function publicMutation<Mutation extends FunctionReference<'mutation'>>(
  baseUrl: string,
  mutation: Mutation,
  args: Mutation['_args']
): Promise<FunctionReturnType<Mutation>> {
  return call(baseUrl, `/api/mutation/${getFunctionName(mutation)}`, args) as never;
}
