import { toAbsoluteUrl } from './seo';

/** The page a pickup pass opens (#420); its QR code holds the same link. */
export const pickupPassUrl = (token: string): string => toAbsoluteUrl(`/pickup#${token}`)!;

/** The pass in a scanned code or typed link, whatever server it was made on; else null. */
export function pickupTokenFromCode(code: string): string | null {
  const match = code.trim().match(/^https?:\/\/[^/\s]+\/pickup\/?(?:\?[^#\s]*)?#([\w-]+)$/i);
  return match ? match[1] : null;
}
