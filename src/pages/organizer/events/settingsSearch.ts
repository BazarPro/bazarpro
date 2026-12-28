import { isSettingsTab, type SettingsTab } from './settingsTabs';

export interface FoundSetting {
  tab: SettingsTab;
  name: string;
  element: HTMLElement;
}

/** Found at once; more would be a list to read, not an answer */
const SHOWN = 8;

const plain = (text: string | null | undefined) =>
  (text ?? '')
    .replace(/\s+/g, ' ')
    .replace(/\s*\*$/, '')
    .trim();

/**
 * The settings that match, read from the form itself: every tab stays mounted, so whatever
 * can be set is found under the words it shows, in both languages, without a list to keep.
 * Matches in the name come first, then those in its explanation (`data-hint` of InfoTip).
 */
export function findSettings(form: ParentNode, query: string): FoundSetting[] {
  const words = plain(query).toLowerCase().split(' ').filter(Boolean);
  if (words.join('').length < 2) return [];
  const has = (text: string) => words.every((word) => text.toLowerCase().includes(word));
  const byName: FoundSetting[] = [];
  const byHint: FoundSetting[] = [];
  const seen = new Set<string>();
  for (const panel of form.querySelectorAll<HTMLElement>('[data-settings-tab]')) {
    const tab = panel.dataset.settingsTab ?? null;
    if (!isSettingsTab(tab)) continue;
    for (const element of panel.querySelectorAll<HTMLElement>('label, legend, h2, h3')) {
      const name = plain(element.textContent);
      const key = `${tab} ${name}`;
      // Only what has a name on screen; the heading of the tab is the tab
      if (!name || element.classList.contains('sr-only') || seen.has(key)) continue;
      const hint =
        element.parentElement?.querySelector<HTMLElement>('[data-hint]')?.dataset.hint ?? '';
      if (has(name)) byName.push({ tab, name, element });
      else if (has(`${name} ${hint}`)) byHint.push({ tab, name, element });
      else continue;
      seen.add(key);
    }
  }
  return [...byName, ...byHint].slice(0, SHOWN);
}
