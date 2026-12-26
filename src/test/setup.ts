import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, beforeEach } from 'vitest';
import i18n from '../i18n';
import { resources } from '../i18n/resources';

// All texts at hand, so tests switch the language without waiting for a chunk
for (const [language, namespaces] of Object.entries(resources)) {
  for (const [namespace, texts] of Object.entries(namespaces)) {
    i18n.addResourceBundle(language, namespace, texts);
  }
}

// The default of one second is short for a busy CI runner; a passing test does not wait
configure({ asyncUtilTimeout: 4000 });

// Tests read the German texts, whatever language the test browser reports
beforeEach(async () => {
  if (i18n.resolvedLanguage !== 'de') await i18n.changeLanguage('de');
});

// Testing Library only auto-cleans when Vitest globals are enabled
afterEach(() => {
  cleanup();
});
