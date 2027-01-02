import { fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { SettingsSearch } from './SettingsSearch';

const onOpenTab = vi.fn();

function Settings() {
  const form = useRef<HTMLDivElement>(null);
  return (
    <>
      <SettingsSearch form={form} onOpenTab={onOpenTab} />
      <div ref={form}>
        <div data-settings-tab="sale">
          <h2 className="sr-only">Wie wird verkauft?</h2>
          <div>
            <label htmlFor="offers">Preisvorschläge online</label>
            <button type="button" data-hint="Käufer handeln einen Rabatt aus" />
            <input id="offers" />
          </div>
          <div>
            <label htmlFor="discounts">Artikel rabattieren</label>
            <input id="discounts" />
          </div>
        </div>
        <div data-settings-tab="basics" hidden>
          <label htmlFor="title">Titel des Basars *</label>
          <input id="title" />
        </div>
      </div>
    </>
  );
}

const type = (value: string) =>
  fireEvent.change(screen.getByRole('combobox'), { target: { value } });
const names = () => screen.queryAllByRole('option').map((option) => option.textContent);

describe('SettingsSearch', () => {
  it('finds settings of every tab, by name before those by their explanation', () => {
    render(<Settings />);
    type('rabatt');
    expect(names()).toEqual(['Artikel rabattierenVerkauf', 'Preisvorschläge onlineVerkauf']);
    type('titel');
    expect(names()).toEqual(['Titel des BasarsTermin & Ort']);
    // The heading of a tab is no setting
    type('wie wird');
    expect(names()).toEqual([]);
    expect(screen.getByRole('status')).toHaveTextContent('„wie wird“');
  });

  it('opens the tab and leads to the setting', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    render(<Settings />);
    type('rabatt');
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
    expect(onOpenTab).toHaveBeenCalledWith('sale');
    await vi.waitFor(() => expect(screen.getByLabelText('Artikel rabattieren')).toHaveFocus());
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });
});
