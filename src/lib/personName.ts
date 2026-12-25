import i18n from '../i18n';
import { TEXT_LIMITS } from '../shared/textLimits';

/**
 * For `.refine()`: a first or last name within its limit. Too long ones are named instead of
 * cut while pasting; a longer name saved before the limit existed stays allowed, like in
 * the backend.
 */
export function personNameLimit(saved: string | undefined) {
  return [
    (name: string | undefined) =>
      !name || name === saved || name.trim().length <= TEXT_LIMITS.personName,
    {
      error: () =>
        i18n.t('text.tooLong.personName', { ns: 'errors', max: TEXT_LIMITS.personName }) as string,
    },
  ] as const;
}
