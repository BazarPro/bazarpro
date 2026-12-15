import 'i18next';
import type { SiteResources } from './lib/texts';

// In place of the app's src/i18n/i18next.d.ts, with the texts of the site as well
declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'common';
    resources: SiteResources;
  }
}
