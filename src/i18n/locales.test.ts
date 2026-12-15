import { describe, it } from 'vitest';
import { LOCALES } from '../shared/constants';
import { expectSameTexts } from './expectSameTexts';
import { resources } from './resources';

describe('translations', () => {
  it.each(LOCALES.filter((locale) => locale !== 'de'))(
    '%s has every text of German, with the same placeholders',
    (locale) => expectSameTexts(resources, locale)
  );
});
