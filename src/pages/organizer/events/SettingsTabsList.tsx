import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { TabsList, TabsTrigger } from '../../../components/ui/tabs';
import { SETTINGS_TABS, settingsTabKey, type SettingsTab } from './settingsTabs';

/**
 * The row of tabs, the same for editing the settings and for reading them after the bazaar.
 * On phones it scrolls sideways, a fade at the edge says so, and the open tab is always in
 * view. `invalid` marks tabs with errors.
 */
export function SettingsTabsList({
  active,
  directSale,
  invalid,
}: {
  active: string;
  directSale?: boolean;
  invalid?: (tab: SettingsTab) => boolean;
}) {
  const { t } = useTranslation('organizer');
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const tab = list.current?.querySelector('[data-state="active"]');
    if (!list.current || !tab) return;
    // Only the row moves, never the page
    const row = list.current.getBoundingClientRect();
    const open = tab.getBoundingClientRect();
    list.current.scrollLeft += open.left + open.width / 2 - (row.left + row.width / 2);
  }, [active]);
  return (
    <TabsList
      ref={list}
      aria-label={t('settingsPage.title')}
      className="flex h-auto w-full justify-start overflow-x-auto scroll-edges *:shrink-0 sm:grid sm:grid-cols-6"
    >
      {SETTINGS_TABS.map((id) => (
        <TabsTrigger key={id} value={id} className="px-3 py-1.5">
          {t(`wizard.short.${settingsTabKey(id, directSale)}`)}
          {invalid?.(id) && (
            <span
              className="size-1.5 rounded-full bg-destructive"
              aria-label={t('wizard.fixErrors')}
            />
          )}
        </TabsTrigger>
      ))}
    </TabsList>
  );
}
