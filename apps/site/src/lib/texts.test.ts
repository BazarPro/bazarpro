import { LOCALES } from '@app/shared/constants';
import { expectSameTexts } from '@app/i18n/expectSameTexts';
import { describe, it } from 'vitest';
import { siteTexts } from './texts';

describe('translations of the site', () => {
  it.each(LOCALES.filter((locale) => locale !== 'de'))(
    '%s has every text of German, with the same placeholders',
    (locale) => expectSameTexts(siteTexts, locale)
  );
});
