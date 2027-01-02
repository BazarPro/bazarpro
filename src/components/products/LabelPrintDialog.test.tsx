import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Doc, Id } from '../../lib/api/types';
import { downloadLabels } from '../../lib/productQRCodePdf';
import { LabelPrintDialog } from './LabelPrintDialog';

type Answer = { format: string; labels: Record<string, unknown>[] };
const loaded = vi.hoisted(() => ({ value: undefined as Answer | undefined }));
const client = vi.hoisted(() => ({
  // By default every item gets its label, on the sheet of its bazaar
  query: vi.fn(async (_fn: unknown, args: { productIds: string[]; eventId?: string }) => ({
    format: args.eventId === 'next' ? 'small' : 'standard',
    labels: args.productIds.map((productId) => ({ productId, title: 'Teil', sortCode: 17 })),
    ...loaded.value,
  })),
}));
const asked = vi.hoisted(() => ({ value: [] as string[] }));
const askForPrint = vi.hoisted(() => vi.fn(async () => null));
const clashes = vi.hoisted(() => ({ value: undefined as string[] | undefined }));
vi.mock('../../lib/api/react', () => ({
  useApiClient: () => client,
  useQuery: (_fn: unknown, args: unknown) =>
    args === 'skip'
      ? undefined
      : (args as { eventIds?: string[] }).eventIds
        ? clashes.value
        : undefined,
  useOptionalQuery: () => asked.value,
  useMutation: () => askForPrint,
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('../../lib/productQRCodePdf', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/productQRCodePdf')>()),
  downloadLabels: vi.fn(async () => 1),
}));

const DAY = 24 * 3600 * 1000;
const event = (id: string, title: string, inDays: number, labelFormat?: 'small' | 'standard') =>
  ({
    _id: id,
    title,
    startDate: Date.now() + inDays * DAY,
    endDate: Date.now() + inDays * DAY + 6 * 3600 * 1000,
    features: labelFormat ? { labelFormat } : undefined,
  }) as unknown as Doc<'events'>;

const product = (n: number, eventIds: string[], sold = false) => ({
  _id: `p${n}` as Id<'products'>,
  eventIds,
  sold,
});

const events = [
  event('later', 'Fahrradbörse', 30),
  event('next', 'Kinderbasar Kita Sonnenschein', 3, 'small'),
  event('past', 'Herbstbasar', -10, 'small'),
];
// 42 unsold items at the children's bazaar: two sheets of 40 small labels
const products = [
  ...Array.from({ length: 42 }, (_, i) => product(i, ['next', 'past'])),
  product(100, ['next'], true),
  product(101, ['later']),
];

function renderDialog(eventId?: string) {
  render(
    <LabelPrintDialog
      open
      onOpenChange={() => {}}
      events={events}
      products={products}
      eventId={eventId}
    />
  );
}

describe('LabelPrintDialog', () => {
  beforeEach(() => {
    vi.mocked(downloadLabels).mockClear();
    loaded.value = undefined;
  });

  it('offers the next bazaar with its format and the number of sheets', async () => {
    renderDialog();
    expect(await screen.findByText('42 Etiketten auf 2 A4-Seiten')).toBeInTheDocument();
    expect(screen.getByText('Format Klein: 40 kleine Etiketten pro Seite')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Basar' })).toHaveTextContent(
      'Kinderbasar Kita Sonnenschein'
    );
  });

  const explanation = async () => {
    fireEvent.focus(await screen.findByRole('button', { name: 'Mehr erfahren' }));
    return screen.findByRole('tooltip');
  };

  it('says what the sorting mark is, only where the labels carry one (#494)', async () => {
    const { unmount } = render(
      <LabelPrintDialog open onOpenChange={() => {}} events={events} products={products} />
    );
    expect(await explanation()).toHaveTextContent(/ist das Sortierzeichen.*keine Größe/);
    unmount();
    loaded.value = { format: 'small', labels: [{ productId: 'p1', title: 'Teil' }] };
    render(<LabelPrintDialog open onOpenChange={() => {}} selection={['p1' as Id<'products'>]} />);
    expect(await screen.findByText('1 Etikett auf 1 A4-Seite')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mehr erfahren' })).not.toBeInTheDocument();
  });

  it('tells the seller when the labels of a bazaar can be reused', async () => {
    const reusable = {
      ...events[0],
      features: { labelFormat: 'small', labelMark: 'universal' },
    } as unknown as Doc<'events'>;
    render(
      <LabelPrintDialog
        open
        onOpenChange={() => {}}
        events={[reusable]}
        products={products}
        eventId="later"
      />
    );
    expect(await explanation()).toHaveTextContent(/jedem Basar mit Universal-Etiketten wieder/);
  });

  it('warns the seller when another seller has the same pattern at the bazaar', async () => {
    clashes.value = ['next'];
    renderDialog('next');
    expect(await screen.findByRole('note')).toHaveTextContent('nur im Zusatzbuchstaben');
    clashes.value = undefined;
  });

  const download = async () => {
    const button = screen.getByRole('button', { name: 'PDF herunterladen' });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await waitFor(() => expect(downloadLabels).toHaveBeenCalled());
    const [, sections, event] = vi.mocked(downloadLabels).mock.calls[0];
    return {
      event,
      sections: sections.map(({ format, labels, startAt }) => ({
        format,
        startAt,
        ids: labels.map(({ productId }) => productId as string),
      })),
    };
  };

  it('prints given items with a start place, without choosing a bazaar', async () => {
    render(
      <LabelPrintDialog
        open
        onOpenChange={() => {}}
        selection={['p1' as Id<'products'>]}
        eventId="next"
      />
    );
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    fireEvent.change(await screen.findByLabelText('Erstes freies Feld auf dem Bogen'), {
      target: { value: '5' },
    });
    expect(await download()).toEqual({
      event: 'next',
      sections: [{ format: 'small', startAt: 5, ids: ['p1'] }],
    });
  });

  it('starts on a free place of a partly used sheet, typed or tapped (#238)', async () => {
    renderDialog('next');
    expect(await screen.findByText('42 Etiketten auf 2 A4-Seiten')).toBeInTheDocument();
    const field = screen.getByLabelText('Erstes freies Feld auf dem Bogen');
    fireEvent.click(await screen.findByRole('button', { name: 'Ab Feld 6 drucken' }));
    expect(field).toHaveValue(6);
    fireEvent.change(field, { target: { value: '40' } });
    // One label left on the first sheet, 41 need two more
    expect(await screen.findByText('42 Etiketten auf 3 A4-Seiten')).toBeInTheDocument();
    expect((await download()).sections[0].startAt).toBe(40);
  });

  it('shows the sheets as they are printed, one at a time', async () => {
    renderDialog('next');
    const preview = await screen.findByTestId('print-preview');
    await waitFor(() => expect(preview.textContent).toContain('Teil'));
    const first = preview.textContent!.split('Teil').length - 1;
    expect(first).toBe(40);
    fireEvent.click(screen.getByRole('button', { name: 'Nächste Seite' }));
    await waitFor(() => expect(preview.textContent!.split('Teil').length - 1).toBe(2));
    // The places to tap belong to the first sheet
    expect(screen.queryByRole('button', { name: /^Ab Feld/ })).not.toBeInTheDocument();
  });

  it('prints the unsold items of the chosen bazaar for that bazaar', async () => {
    renderDialog('later');
    expect(await screen.findByText('1 Etikett auf 1 A4-Seite')).toBeInTheDocument();
    expect(screen.getByText('Format Standard: 12 große Etiketten pro Seite')).toBeInTheDocument();
    expect(await download()).toEqual({
      event: 'later',
      sections: [{ format: 'standard', startAt: 1, ids: ['p101'] }],
    });
  });

  it('falls back to all available items without a bazaar', async () => {
    render(
      <LabelPrintDialog open onOpenChange={() => {}} events={[events[2]]} products={products} />
    );
    expect(await screen.findByText('43 Etiketten auf 4 A4-Seiten')).toBeInTheDocument();
    const { event, sections } = await download();
    expect(event).toBeUndefined();
    expect(sections[0].ids).toHaveLength(43);
  });

  it('splits items of bazaars with different sheets, each with its free place', async () => {
    const label = (productId: string, format: string) => ({ productId, title: 'Teil', format });
    loaded.value = {
      format: 'standard',
      labels: [label('a', 'small'), label('b', 'standard'), label('c', 'small')],
    };
    const selection = ['a', 'b', 'c'] as Id<'products'>[];
    render(<LabelPrintDialog open onOpenChange={() => {}} selection={selection} />);
    expect(await screen.findByText('2 Etiketten auf 1 A4-Seite')).toBeInTheDocument();
    expect(screen.getByText('1 Etikett auf 1 A4-Seite')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Erstes freies Feld (kleine Etiketten)'), {
      target: { value: '40' },
    });
    expect(screen.getByText('2 Etiketten auf 2 A4-Seiten')).toBeInTheDocument();
    expect((await download()).sections).toEqual([
      { format: 'small', startAt: 40, ids: ['a', 'c'] },
      { format: 'standard', startAt: 1, ids: ['b'] },
    ]);
  });

  it('keeps the chosen bazaar when new data comes in', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    const dialog = (list: typeof products) => (
      <LabelPrintDialog open onOpenChange={() => {}} events={events} products={list} />
    );
    const { rerender } = render(dialog(products));
    fireEvent.click(await screen.findByRole('combobox', { name: 'Basar' }));
    fireEvent.keyDown(await screen.findByRole('option', { name: /Fahrradbörse/ }), {
      key: 'Enter',
    });
    expect(screen.getByRole('combobox', { name: 'Basar' })).toHaveTextContent('Fahrradbörse');
    rerender(dialog(products.map((one) => ({ ...one }))));
    expect(screen.getByRole('combobox', { name: 'Basar' })).toHaveTextContent('Fahrradbörse');
  });

  it('prints first what has no label yet, and all on request', async () => {
    loaded.value = {
      format: 'small',
      labels: products
        .slice(0, 42)
        .map(({ _id }, i) => ({ productId: _id, title: 'Teil', missing: i < 3 || undefined })),
    };
    renderDialog('next');
    expect(await screen.findByText('3 Etiketten auf 1 A4-Seite')).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Alle (42)' }));
    expect(screen.getByText('42 Etiketten auf 2 A4-Seiten')).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Nur fehlende (3)' }));
    expect((await download()).sections[0].ids).toEqual(['p0', 'p1', 'p2']);
  });

  it('prints what was picked by hand, whether it has a label or not', async () => {
    loaded.value = {
      format: 'small',
      labels: [
        { productId: 'a', title: 'Teil', missing: true },
        { productId: 'b', title: 'Teil' },
      ],
    };
    render(
      <LabelPrintDialog open onOpenChange={() => {}} selection={['a', 'b'] as Id<'products'>[]} />
    );
    expect(await screen.findByText('2 Etiketten auf 1 A4-Seite')).toBeInTheDocument();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
  });

  it('lets sellers without a printer say so, only where the bazaar prints for them', async () => {
    const printing = {
      ...events[1],
      features: { labelFormat: 'small', printHelp: true },
    } as unknown as Doc<'events'>;
    const { unmount } = render(
      <LabelPrintDialog open onOpenChange={() => {}} events={[printing]} products={products} />
    );
    fireEvent.click(await screen.findByLabelText('Ich habe keinen Drucker'));
    await waitFor(() =>
      expect(askForPrint).toHaveBeenCalledWith({ eventId: 'next', wanted: true })
    );
    unmount();
    renderDialog('next');
    expect(await screen.findByText('42 Etiketten auf 2 A4-Seiten')).toBeInTheDocument();
    expect(screen.queryByLabelText('Ich habe keinen Drucker')).not.toBeInTheDocument();
  });
});
