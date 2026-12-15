/**
 * Everything may be crawled; the sitemaps name the pages of this site and those of the app
 * (bazaars, articles, legal texts), which one Search Console domain property covers.
 */
export function siteRobotsTxt(siteUrl: string, appUrl: string): string {
  return [
    'User-agent: *',
    'Allow: /',
    `Sitemap: ${siteUrl}/sitemap.xml`,
    `Sitemap: ${appUrl}/sitemap.xml`,
    '',
  ].join('\n');
}
