/** "24.12.2026" and "24.12." are no phone numbers */
const DATES = /\b\d{1,2}\.\s?\d{1,2}\.(\s?\d{2,4})?/g;
/** Starts with 0 or a country code and has at least seven digits */
const PHONE = /(?:\+\d|\b0\d)(?:[\s/().-]*\d){5,}/;
const EMAIL = /\S@\S+\.\S/;
const LINK = /https?:\/\/|\bwww\.|\b[\w-]+\.(?:de|com|net|org|eu|at|ch|info|me|io|shop)\b/i;

/** Whether a public text seems to contain a phone number, an email address or a link. */
export function hasContactDetails(text: string): boolean {
  return EMAIL.test(text) || LINK.test(text) || PHONE.test(text.replace(DATES, ' '));
}
