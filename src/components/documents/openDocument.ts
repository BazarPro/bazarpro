import { Capacitor } from '@capacitor/core';
import type { MouseEvent } from 'react';
import { toast } from 'sonner';
import { useApiClient } from '../../lib/api/react';
import type { DocumentView } from '../../lib/api/types';
import { isPdf, type DraftDocument } from '../../lib/documents';
import { getUserFacingErrorMessage } from '../../lib/errors';

/** The app hands a file to the share sheet, its web view opens and saves nothing. */
async function share(blob: Blob, title: string, contentType: string) {
  // Only the app needs it: pages for visitors stay small
  const { saveFile } = await import('../../lib/saveFile');
  const ending = isPdf(contentType) ? 'pdf' : contentType.replace(/^.*\//, '');
  await saveFile(blob, `${title.replace(/[/\\:*?"<>|]/g, '_')}.${ending}`);
}

/** Opens an upload that is not saved yet; its type is the one the server found. */
export async function openLocalFile({ file, title, contentType }: DraftDocument) {
  if (!file) return;
  const blob = new Blob([file], { type: contentType });
  if (Capacitor.isNativePlatform()) return share(blob, title, contentType);
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank', 'noopener');
  // The new tab has read it by then
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Attributes of a link to a document: a picture opens in a new tab, a PDF is saved under its
 * title. In the app the session is no cookie, so the file is loaded first.
 */
export function useDocumentLink() {
  const client = useApiClient();
  return ({ _id, title, contentType }: DocumentView) => ({
    href: client.documentUrl(_id),
    // Without a name: the server gives it
    ...(isPdf(contentType) ? { download: '' } : { target: '_blank', rel: 'noopener noreferrer' }),
    onClick: async (event: MouseEvent) => {
      if (!Capacitor.isNativePlatform()) return;
      event.preventDefault();
      try {
        await share(await client.downloadDocument(_id), title, contentType);
      } catch (error) {
        toast.error(getUserFacingErrorMessage(error));
      }
    },
  });
}
