import { fireEvent, render, screen } from '@testing-library/react';
import { FormProvider, useForm } from 'react-hook-form';
import { describe, expect, it, vi } from 'vitest';
import { getFunctionName } from '../../../../lib/api/functions';
import type { FunctionReference } from '../../../../lib/api/types';
import { MyProductSelectEvents } from './MyProductSelectEvents';

const HOUR = 3_600_000;
const events = vi.hoisted(() => [] as Record<string, unknown>[]);
const places = vi.hoisted(() => ({ current: null as unknown }));
const CATEGORIES = [
  { _id: 'shoes', label: 'Schuhe' },
  { _id: 'boots', label: 'Stiefel', parentCategory: 'shoes' },
];
vi.mock('../../../../lib/api/react', () => ({
  useQuery: (query: FunctionReference<'query'>) => {
    const name = getFunctionName(query);
    if (name === 'sellerNumbers.getMyItemPlaces') return places.current;
    return name === 'categories.getAllCategories' ? CATEGORIES : events;
  },
}));

const bazaar = (id: string, startsIn: number) => ({
  _id: id,
  title: id,
  location: 'Ulm',
  startDate: Date.now() + startsIn * HOUR,
  endDate: Date.now() + (startsIn + 8) * HOUR,
});
events.push(bazaar('Bald', 24), bazaar('Läuft', -1));

describe('bazaars of an item', () => {
  it('offers no bazaar whose registration of items is closed, and says so', () => {
    const onEventsChange = vi.fn();
    render(<MyProductSelectEvents selectedEvents={[]} onEventsChange={onEventsChange} />);
    expect(screen.getByRole('checkbox', { name: /Läuft/ })).toBeDisabled();
    expect(screen.getByText(/Artikel-Anmeldung seit .* geschlossen/)).toBeVisible();
    expect(screen.getByText(/Artikel anmelden bis/)).toBeVisible();
    fireEvent.click(screen.getByRole('checkbox', { name: /Bald/ }));
    expect(onEventsChange).toHaveBeenCalledWith(['Bald']);
  });

  it('lets an announced item be taken off and put back before saving', () => {
    const onEventsChange = vi.fn();
    const props = { onEventsChange, announcedEvents: ['Läuft'] };
    const { rerender } = render(<MyProductSelectEvents selectedEvents={['Läuft']} {...props} />);
    fireEvent.click(screen.getByRole('checkbox', { name: /Läuft/ }));
    expect(onEventsChange).toHaveBeenLastCalledWith([]);
    rerender(<MyProductSelectEvents selectedEvents={[]} {...props} />);
    fireEvent.click(screen.getByRole('checkbox', { name: /Läuft/ }));
    expect(onEventsChange).toHaveBeenLastCalledWith(['Läuft']);
  });

  it('counts a changed tick as an unsaved change, ticked back as none (#465)', () => {
    function Form() {
      const methods = useForm({ defaultValues: { eventIds: ['Läuft'] } });
      return (
        <FormProvider {...methods}>
          <MyProductSelectEvents announcedEvents={['Läuft']} />
          <output>{methods.formState.isDirty ? 'geändert' : 'gleich'}</output>
        </FormProvider>
      );
    }
    render(<Form />);
    expect(screen.getByText('gleich')).toBeVisible();
    fireEvent.click(screen.getByRole('checkbox', { name: /Bald/ }));
    expect(screen.getByText('geändert')).toBeVisible();
    fireEvent.click(screen.getByRole('checkbox', { name: /Bald/ }));
    expect(screen.getByText('gleich')).toBeVisible();
    // Off and on again changes the order at most
    fireEvent.click(screen.getByRole('checkbox', { name: /Läuft/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Läuft/ }));
    expect(screen.getByText('gleich')).toBeVisible();
  });

  it('leaves the bazaar to the team once it took the item in (#472)', () => {
    const onEventsChange = vi.fn();
    render(
      <MyProductSelectEvents
        selectedEvents={['Läuft']}
        announcedEvents={['Läuft']}
        statusAt={new Map([['Läuft', 'available' as const]])}
        onEventsChange={onEventsChange}
      />
    );
    expect(screen.getByRole('checkbox', { name: /Läuft/ })).toBeDisabled();
    expect(screen.getByText('Angenommen')).toBeVisible();
  });

  it('shows the places left at a chosen bazaar and which limit the items exceed (#426)', () => {
    places.current = {
      limit: 20,
      taken: 5,
      categories: [{ categoryId: 'shoes', limit: 3, taken: 2 }],
    };
    const props = { onEventsChange: vi.fn(), newCategoriesAt: () => ['boots', 'boots'] };
    const { rerender } = render(<MyProductSelectEvents selectedEvents={[]} {...props} />);
    expect(screen.queryByText(/Schuhe/)).toBeNull();
    rerender(<MyProductSelectEvents selectedEvents={['Bald']} {...props} />);
    expect(screen.getByText('noch 13 von 20 Artikeln möglich')).toBeVisible();
    expect(screen.getByText('Schuhe: 1 zu viel (höchstens 3)')).toBeVisible();
  });
});
