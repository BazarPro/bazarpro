import { fireEvent, render, screen } from '@testing-library/react';
import { FormProvider, useForm } from 'react-hook-form';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getFunctionName } from '../../../../lib/api/functions';
import type { FunctionReference } from '../../../../lib/api/types';
import { BulkEventAssignmentDialog } from './BulkEventAssignmentDialog';
import { MyProductSelectEvents } from './MyProductSelectEvents';

const HOUR = 3_600_000;
const events = vi.hoisted(() => [] as Record<string, unknown>[]);
const places = vi.hoisted(() => ({ current: null as unknown }));
const CATEGORIES = [
  { _id: 'shoes', label: 'Schuhe' },
  { _id: 'boots', label: 'Stiefel', parentCategory: 'shoes' },
];
const applications = vi.hoisted(() => ({ current: [] as unknown[] }));
vi.mock('../../../../lib/api/react', () => {
  const useQuery = (query: FunctionReference<'query'>) => {
    const name = getFunctionName(query);
    if (name === 'eventApplications.getMyApplications') return applications.current;
    if (name === 'sellerNumbers.getMyItemPlaces') return places.current;
    return name === 'categories.getAllCategories' ? CATEGORIES : events;
  };
  return { useQuery, useOptionalQuery: useQuery };
});

const bazaar = (id: string, startsIn: number) => ({
  _id: id,
  title: id,
  location: 'Ulm',
  startDate: Date.now() + startsIn * HOUR,
  endDate: Date.now() + (startsIn + 8) * HOUR,
});
events.push(bazaar('Bald', 24), bazaar('Läuft', -1));

describe('without a bazaar to choose (#486)', () => {
  const bazaars = [...events];
  beforeEach(() => void (events.length = 0));
  afterEach(() => void events.push(...bazaars));
  const bulk = () =>
    render(
      <BulkEventAssignmentDialog
        open
        onOpenChange={vi.fn()}
        selectedCount={2}
        selectedEventIds={[]}
        onSelectedEventsChange={vi.fn()}
        onSave={vi.fn()}
        isSubmitting={false}
      />,
      { wrapper: MemoryRouter }
    );

  it('says that the application still runs, and has nothing to save', () => {
    applications.current = [{ event: { title: 'Herbstbasar' }, status: 'open', appliedAt: 1 }];
    bulk();
    expect(screen.getByText('Deine Bewerbung läuft noch')).toBeVisible();
    expect(screen.getByText(/„Herbstbasar“/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Speichern' })).toBeDisabled();
  });

  it('leads to the bazaars after a refusal', () => {
    applications.current = [{ event: { title: 'Herbstbasar' }, status: 'declined', appliedAt: 1 }];
    render(<MyProductSelectEvents selectedEvents={[]} />, { wrapper: MemoryRouter });
    expect(screen.queryByText(/Wähle die Basare/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Basar finden' })).toHaveAttribute(
      'href',
      '/browse-events'
    );
  });
});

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

  it('counts the item of the form with its category (#426)', () => {
    places.current = {
      limit: 20,
      taken: 5,
      categories: [{ categoryId: 'shoes', limit: 3, taken: 3 }],
    };
    function Form() {
      const methods = useForm({ defaultValues: { eventIds: ['Bald'], categoryId: 'boots' } });
      return (
        <FormProvider {...methods}>
          <MyProductSelectEvents />
        </FormProvider>
      );
    }
    render(<Form />);
    expect(screen.getByText('noch 14 von 20 Artikeln möglich')).toBeVisible();
    expect(screen.getByText('Schuhe: 1 zu viel (höchstens 3)')).toBeVisible();
  });
});
