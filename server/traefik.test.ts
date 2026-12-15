import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const compose = readFileSync(path.join(import.meta.dirname, '../docker-compose.yml'), 'utf8');

function label(name: string): string | undefined {
  const key = `'traefik.http.routers.${name}=`;
  const line = compose.split('\n').find((entry) => entry.includes(key));
  return line
    ?.slice(line.indexOf(key) + key.length, line.lastIndexOf("'"))
    .replaceAll('${DOMAIN_NAME:-bazarpro.de}', 'bazarpro.de');
}

/** Traefik's order: the priority of the router, by default the length of its rule. */
const priority = (router: string) =>
  Number(label(`${router}.priority`) ?? label(`${router}.rule`)!.length);

// Review apps have one host and routers of their own, so only production shows a mistake here
describe('Traefik routers of production', () => {
  it('send /api of both domains to the backend, not to the web server', () => {
    const rule = label('backend-prod.rule');
    expect(rule).toContain('Host(`bazarpro.de`)');
    expect(rule).toContain('Host(`app.bazarpro.de`)');
    expect(rule).toContain('PathPrefix(`/api`)');
    expect(priority('backend-prod')).toBeGreaterThan(priority('frontend-prod'));
  });
});
