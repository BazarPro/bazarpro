import { describe, expect, it } from 'vitest';
import { isTrackedHost, trackedUrl } from './plausible';

const APP = 'https://app.bazarpro.de';

describe('isTrackedHost', () => {
  it('counts the app on its own subdomain into the site of the main domain', () => {
    expect(isTrackedHost('bazarpro.de', 'bazarpro.de', APP)).toBe(true);
    expect(isTrackedHost('www.bazarpro.de', 'bazarpro.de', APP)).toBe(true);
    expect(isTrackedHost('app.bazarpro.de', 'bazarpro.de', APP)).toBe(true);
  });

  it('leaves out previews and other hosts', () => {
    expect(isTrackedHost('review-1.bazarpro.de', 'bazarpro.de', APP)).toBe(false);
    expect(isTrackedHost('localhost', 'bazarpro.de', APP)).toBe(false);
    expect(isTrackedHost('app.bazarpro.de', 'bazarpro.de')).toBe(false);
    expect(isTrackedHost('app.bazarpro.de', 'bazarpro.de', 'not an address')).toBe(false);
  });
});

describe('trackedUrl', () => {
  it('names the route instead of ids and invitation tokens', () => {
    expect(trackedUrl(`${APP}/events/view/42/checkout`, APP)).toBe(
      `${APP}/events/view/:eventId/checkout`
    );
    expect(trackedUrl(`${APP}/invite/secret`, APP)).toBe(`${APP}/invite/:token`);
    expect(trackedUrl(`${APP}/volunteer/secret`, APP)).toBe(`${APP}/volunteer/:token`);
    expect(trackedUrl(`${APP}/volunteer/confirm/secret`, APP)).toBe(
      `${APP}/volunteer/confirm/:token`
    );
    expect(trackedUrl(`${APP}/my-products`, APP)).toBe(`${APP}/my-products`);
  });

  it('keeps the public pages apart', () => {
    expect(trackedUrl(`${APP}/public-events/42`, APP)).toBe(`${APP}/public-events/42`);
    expect(trackedUrl(`${APP}/products/view/7`, APP)).toBe(`${APP}/products/view/7`);
  });

  it('keeps only campaigns of the query, no codes or searches', () => {
    expect(trackedUrl(`${APP}/proof#private-token`, APP)).toBe(`${APP}/proof`);
    expect(trackedUrl(`${APP}/login?resetCode=123&utm_source=flyer#x`, APP)).toBe(
      `${APP}/login?utm_source=flyer`
    );
    expect(trackedUrl(`${APP}/bazaars?q=Ulm`, APP)).toBe(`${APP}/bazaars`);
  });

  it('leaves the addresses of other sites alone', () => {
    expect(trackedUrl('https://example.org/a?b=c', APP)).toBe('https://example.org/a?b=c');
    expect(trackedUrl('', APP)).toBe('');
  });
});
