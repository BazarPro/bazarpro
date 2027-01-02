import { useId, useState, type KeyboardEvent, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { SearchInput } from '../../../components/ui/search-input';
import { cn } from '../../../lib/utils';
import { findSettings, type FoundSetting } from './settingsSearch';
import { settingsTabKey, type SettingsTab } from './settingsTabs';

/** Finds a setting by its name or explanation, opens its tab and goes to it. */
export function SettingsSearch({
  form,
  directSale,
  onOpenTab,
}: {
  /** With every tab mounted: the settings are read from it */
  form: RefObject<HTMLElement | null>;
  directSale?: boolean;
  onOpenTab: (tab: SettingsTab) => void;
}) {
  const { t } = useTranslation('organizer');
  const listId = useId();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<FoundSetting[]>([]);
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const asked = query.trim().length >= 2;

  const search = (text: string) => {
    setQuery(text);
    setActive(0);
    setOpen(true);
    setFound(form.current ? findSettings(form.current, text) : []);
  };

  const goTo = ({ tab, element }: FoundSetting) => {
    setOpen(false);
    setQuery('');
    onOpenTab(tab);
    // Once the tab shows
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        element.scrollIntoView({ block: 'center' });
        if (element instanceof HTMLLabelElement) element.control?.focus({ preventScroll: true });
        // Where to look: the name lights up for a moment
        element.animate?.(
          [
            { backgroundColor: 'var(--tag)', color: 'var(--tag-foreground)', borderRadius: '4px' },
            { borderRadius: '4px' },
          ],
          { duration: 1800, easing: 'ease-in' }
        );
      })
    );
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      setOpen(false);
    } else if (event.key === 'Enter' && found[active]) {
      event.preventDefault();
      goTo(found[active]);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((index) => (found.length ? (index + step + found.length) % found.length : 0));
    }
  };

  const showList = open && asked;
  return (
    <div
      className="relative w-full sm:w-72"
      onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && setOpen(false)}
    >
      <SearchInput
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-activedescendant={showList && found[active] ? `${listId}-${active}` : undefined}
        aria-label={t('settingsPage.search')}
        placeholder={t('settingsPage.searchPlaceholder')}
        value={query}
        autoComplete="off"
        onChange={(event) => search(event.target.value)}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        data-testid="settings-search"
      />
      {showList && (
        <div className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-lg sm:left-auto sm:w-96">
          <ul id={listId} role="listbox" aria-label={t('settingsPage.search')}>
            {found.map((setting, index) => (
              <li
                key={`${setting.tab} ${setting.name}`}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === active}
                // Before the field loses the focus and the list closes
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => goTo(setting)}
                onPointerMove={() => setActive(index)}
                className={cn('cursor-pointer px-3 py-2.5', index === active && 'bg-accent')}
              >
                <span className="block text-sm font-medium leading-snug">{setting.name}</span>
                <span className="block text-xs text-muted-foreground">
                  {t(`wizard.short.${settingsTabKey(setting.tab, directSale)}`)}
                </span>
              </li>
            ))}
          </ul>
          {found.length === 0 && (
            <p role="status" className="px-3 py-2.5 text-sm text-muted-foreground">
              {t('settingsPage.searchNone', { query: query.trim() })}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
