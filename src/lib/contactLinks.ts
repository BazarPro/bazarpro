/** A piece of the contact text; with `href` it can be tapped. */
export interface ContactPart {
  text: string;
  href?: string;
}

const MAIL = String.raw`[\w.+-]+@[\w-]+(?:\.[\w-]+)+`;
const LINK = String.raw`(?:https?:\/\/|www\.)[^\s<>"]+`;
// From + or 0 on, on one line; a second number after a slash is one of its own
const PHONE = String.raw`(?:\+|\(?0)(?:\d|[ ()–-]|\/(?! ?(?:0\d|\+)))*\d`;
const PARTS = new RegExp(`(${LINK})|(${MAIL})|(${PHONE})`, 'gi');

/**
 * Splits what the organizer wrote as contact into plain text and mail addresses, phone
 * numbers and web links. Postal codes, dates and times stay text: a number needs seven digits.
 */
export function contactParts(text: string): ContactPart[] {
  const parts: ContactPart[] = [];
  let end = 0;
  for (const match of text.matchAll(PARTS)) {
    const [, link, mail, phone] = match;
    // The full stop of the sentence is not part of the address
    const found = (link ?? match[0]).replace(/[.,;:!?)\]]+$/, '');
    const href = link
      ? /^www\./i.test(found)
        ? `https://${found}`
        : found
      : mail
        ? `mailto:${found}`
        : phoneHref(phone, text[match.index - 1]);
    if (!href) continue;
    if (match.index > end) parts.push({ text: text.slice(end, match.index) });
    parts.push({ text: found, href });
    end = match.index + found.length;
  }
  if (end < text.length) parts.push({ text: text.slice(end) });
  return parts;
}

function phoneHref(phone: string, before: string | undefined) {
  if (before && /[\w.:/-]/.test(before)) return undefined;
  const number = phone.replace(/\(0\)/, '').replace(/[^\d+]/g, '');
  const digits = number.replace('+', '').length;
  return digits >= 7 && digits <= 15 ? `tel:${number}` : undefined;
}
