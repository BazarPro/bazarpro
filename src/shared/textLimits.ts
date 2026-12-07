import limits from './textLimits.json';

/**
 * How long what organizers and sellers type may be, in characters. Longer texts work,
 * but look bad on cards, labels and phones: a title over three lines, a name that
 * pushes the price away. The backend reads the same file (backend/src/modules/text_limits.rs).
 * Texts saved before a limit existed may stay as they are until they are changed.
 */
export const TEXT_LIMITS = limits;
export type TextLimit = keyof typeof TEXT_LIMITS;
