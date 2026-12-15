import { resources as appResources, type SourceResources } from '@app/i18n/resources';
import type deCompany from '../locales/de/company.json';
import type deLanding from '../locales/de/landing.json';

/** The texts of the marketing pages: src/locales/<language>/<namespace>.json of the site. */
const files = import.meta.glob<Record<string, unknown>>('../locales/*/*.json', {
  eager: true,
  import: 'default',
});

export const siteTexts: Record<string, Record<string, Record<string, unknown>>> = {};
for (const [path, texts] of Object.entries(files)) {
  const [, language, namespace] = path.match(/locales\/([^/]+)\/([^/]+)\.json$/) ?? [];
  siteTexts[language] ??= {};
  siteTexts[language][namespace] = texts;
}

/** Those of the app (src/locales) and of the site: the shared components need the former. */
export const resources = Object.fromEntries(
  Object.entries(siteTexts).map(([language, texts]) => [
    language,
    { ...appResources[language], ...texts },
  ])
);

/** For TypeScript (i18next.d.ts): t() knows the namespaces of both */
export interface SiteResources extends SourceResources {
  company: typeof deCompany;
  landing: typeof deLanding;
}
