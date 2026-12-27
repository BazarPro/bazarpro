import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useMutation, useQuery } from '../../lib/api/react';
import { type FunctionReference } from '../../lib/api/types';
import { getFunctionName } from '../../lib/api/functions';
import type { Doc, Id, VendorWithCalculations } from '../../lib/api/types';
import { WalkInProductDialog } from './WalkInProductDialog';

vi.mock('../../lib/api/react', () => ({
  useQuery: vi.fn(),
  useQueryResult: () => ({ value: {}, loading: false }),
  useMutation: vi.fn(),
  useApiClient: () => ({}),
}));
vi.mock('../sellers/SellerIdCheck', () => ({ SellerIdCheck: () => <p>Ausweis prüfen</p> }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

// Radix switches measure themselves; jsdom has no ResizeObserver
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const save = vi.fn();
// Stable like query results, so effects depending on them do not loop
const CATEGORIES = [{ _id: 'cat1', label: 'Räder' }];
const PRODUCT = {
  _id: 'prod1',
  title: 'Kinderrad',
  description: 'Rot',
  condition: 'good',
  productCategory: 'cat1',
  price: 40,
  images: ['img1'],
  vendorId: 'erika',
} as unknown as Doc<'products'>;

describe('WalkInProductDialog', () => {
  beforeEach(() => {
    save.mockReset().mockResolvedValue('prod1');
    vi.mocked(useMutation).mockReturnValue(save as unknown as ReturnType<typeof useMutation>);
    vi.mocked(useQuery).mockImplementation(((query: unknown) =>
      getFunctionName(query as FunctionReference<'query'>) === 'categories.getAllCategories'
        ? CATEGORIES
        : undefined) as typeof useQuery);
  });

  // Renders the real ImageUpload: without initial images it once re-rendered in a loop
  it('changes an existing item and keeps its photos without new ones', async () => {
    const onOpenChange = vi.fn();
    render(
      <WalkInProductDialog
        eventId={'evt' as Id<'events'>}
        sellerId={'erika' as Id<'users'>}
        sellerName="Erika"
        product={PRODUCT}
        open
        onOpenChange={onOpenChange}
      />
    );
    expect(screen.getByText('Artikel von Erika bearbeiten')).toBeInTheDocument();
    expect(screen.getByText(/hat 1 Foto/)).toBeInTheDocument();
    // One item at a time when editing
    expect(screen.queryByRole('button', { name: 'Speichern & nächster' })).toBeNull();

    const title = screen.getByLabelText('Titel *');
    expect(title).toHaveValue('Kinderrad');
    fireEvent.change(title, { target: { value: 'Kinderrad 20 Zoll' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));

    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(
        expect.objectContaining({
          productId: 'prod1',
          title: 'Kinderrad 20 Zoll',
          price: 40,
          images: undefined,
        })
      )
    );
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it('starts without a price and does not save an item without one (#473)', async () => {
    render(
      <WalkInProductDialog
        eventId={'evt' as Id<'events'>}
        sellerId={'erika' as Id<'users'>}
        sellerName="Erika"
        open
        onOpenChange={vi.fn()}
      />
    );
    expect(screen.getByLabelText(/^Preis/)).toHaveValue('');
    fireEvent.change(screen.getByLabelText('Titel *'), { target: { value: 'Kinderrad' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Preis ist erforderlich')).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  });
});

describe('taking a new item in at once', () => {
  const HOUR = 60 * 60 * 1000;
  const seller = (rest: object = {}) =>
    ({
      _id: 'erika',
      name: 'Erika',
      managedByEventId: 'evt',
      detailsRecorded: true,
      ...rest,
    }) as unknown as VendorWithCalculations;
  const show = (person: VendorWithCalculations, startsIn = -HOUR) => {
    const event = { _id: 'evt', startDate: Date.now() + startsIn, endDate: Date.now() + 9 * HOUR };
    vi.mocked(useQuery).mockImplementation(
      ((query: unknown) =>
        ({ 'categories.getAllCategories': CATEGORIES, 'events.getEvent': event })[
          getFunctionName(query as FunctionReference<'query'>)
        ]) as typeof useQuery
    );
    render(
      <WalkInProductDialog
        eventId={'evt' as Id<'events'>}
        sellerId={'erika' as Id<'users'>}
        sellerName="Erika"
        seller={person}
        open
        onOpenChange={vi.fn()}
      />
    );
    return screen.getByRole('checkbox', { name: /Gleich annehmen/ });
  };

  beforeEach(() => {
    vi.mocked(useMutation).mockReturnValue(save as unknown as ReturnType<typeof useMutation>);
  });

  it('is on while the bazaar takes items, and can be turned off', () => {
    const accept = show(seller());
    expect(accept).toBeChecked();
    expect(screen.queryByText('Ausweis prüfen')).toBeNull();
    fireEvent.click(accept);
    expect(accept).not.toBeChecked();
    expect(screen.getByText(/nur angemeldet/)).toBeInTheDocument();
  });

  it('is off long before the bazaar', () => {
    expect(show(seller(), 14 * 24 * HOUR)).not.toBeChecked();
  });

  it('waits for the address the bazaar needs', () => {
    const accept = show(seller({ detailsRecorded: false }));
    expect(accept).toBeDisabled();
    expect(accept).not.toBeChecked();
    expect(screen.getByText('Erst wenn die Anschrift eingetragen ist.')).toBeInTheDocument();
    expect(screen.getByText('Ausweis prüfen')).toBeInTheDocument();
  });

  it('does not ask for the ID card again once the address stands', () => {
    const address = { street: 'Weg 1', zipCode: '89073', city: 'Ulm' };
    expect(show(seller({ detailsRecorded: false, ...address }))).toBeChecked();
    expect(screen.queryByText('Ausweis prüfen')).toBeNull();
  });

  it('keeps what is rarely needed folded away', () => {
    show(seller());
    expect(screen.getByText('Beschreibung und Bilder').closest('details')).not.toHaveAttribute(
      'open'
    );
  });
});
