import { expect, it } from 'vitest';
import { isLegalPageIncomplete } from './legalPages';

it('counts a legal page as unfinished the same way everywhere', () => {
  const missing = { hasPlaceholders: false };
  // bazarpro.de shows its built-in text
  expect(isLegalPageIncomplete(missing, false)).toBe(false);
  expect(isLegalPageIncomplete(missing, true)).toBe(true);
  expect(isLegalPageIncomplete({ version: 2, hasPlaceholders: true }, false)).toBe(true);
  expect(isLegalPageIncomplete({ version: 2, hasPlaceholders: false }, true)).toBe(false);
});
