import '@testing-library/jest-dom/vitest';
import appI18n from '@app/i18n';
import { afterEach } from 'vitest';
import { resources } from '../lib/texts';

// Components rendered without SiteRoot translate with the app's instance
for (const [locale, namespaces] of Object.entries(resources)) {
  for (const [namespace, texts] of Object.entries(namespaces)) {
    appI18n.addResourceBundle(locale, namespace, texts);
  }
}

await appI18n.changeLanguage('de');

// Only for the tests with a DOM (`@vitest-environment jsdom`)
if (typeof document !== 'undefined') {
  const { cleanup } = await import('@testing-library/react');
  afterEach(cleanup);
}
