import i18n from '.';

/** Locale for dates, times and numbers in the current language. */
export function dateLocale(): string {
  return i18n.resolvedLanguage === 'en' ? 'en-GB' : 'de-DE';
}

/** The current language for the formatters in shared/, e.g. shared/berlinTime. */
export function sharedLocale(): 'de' | 'en' {
  return i18n.resolvedLanguage === 'en' ? 'en' : 'de';
}

/** "Sa., 13. März, 08:30": a day and time close enough to do without the year. */
export function formatDayTime(at: number): string {
  return new Date(at).toLocaleString(dateLocale(), {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  });
}
