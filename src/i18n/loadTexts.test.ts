import { afterEach, describe, expect, it, vi } from 'vitest';
import i18n, { currentLocale, hasTexts, loadTeamTexts, showLocale } from '.';
import { resources } from './resources';

const removeEnglish = () =>
  Object.keys(resources.en).forEach((namespace) => i18n.removeResourceBundle('en', namespace));

afterEach(() => {
  for (const [namespace, texts] of Object.entries(resources.en)) {
    i18n.addResourceBundle('en', namespace, texts);
  }
  vi.restoreAllMocks();
});

// In this order: once a page of the team has opened, every language brings its texts
describe('texts of a language', () => {
  it('load before the language changes, for visitors without those of the team', async () => {
    removeEnglish();
    const change = showLocale('en');
    expect(currentLocale()).toBe('de');
    await change;
    expect(currentLocale()).toBe('en');
    expect(i18n.t('header.login')).toBe('Log in');
    expect(i18n.hasResourceBundle('en', 'organizer')).toBe(false);
  });

  it('the last of several choices counts', async () => {
    removeEnglish();
    const english = showLocale('en');
    await showLocale('de');
    await english;
    expect(currentLocale()).toBe('de');
  });

  it('a language that cannot be loaded leaves the current one', async () => {
    removeEnglish();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(i18n, 'addResourceBundle').mockImplementationOnce(() => {
      throw new Error('no connection');
    });
    await showLocale('en');
    expect(currentLocale()).toBe('de');
    await showLocale('en');
    expect(currentLocale()).toBe('en');
  });

  it('a page of the team brings its texts, also for the next language', async () => {
    removeEnglish();
    await loadTeamTexts();
    expect(hasTexts('en')).toBe(false);
    await showLocale('en');
    expect(i18n.hasResourceBundle('en', 'organizer')).toBe(true);
  });
});
