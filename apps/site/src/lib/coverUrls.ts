import type { Id } from '@app/lib/api/types';

/**
 * The picture for each cover, by id: `products.getImageUrls` leaves out ids whose file is
 * gone, so its list can be shorter than the ids asked for, and the positions no longer
 * match. Each URL ends in /api/files/{id}. A cover without a file gets ''.
 */
export function coverUrls(covers: Id<'_storage'>[], urls: string[] | undefined) {
  const byId = new Map((urls ?? []).map((url) => [url.split('/').pop() ?? '', url]));
  return Object.fromEntries(covers.map((id) => [id, byId.get(id) ?? ''])) as Record<string, string>;
}
