import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Doc } from '../../../../lib/api/types';
import { itemSampleRows } from '../../../../lib/itemSample';
import { toCsv } from '../../../../lib/pdfTable';
import { MyItemsImportDialog } from './MyItemsImportDialog';

const SIZE = { _id: 'size', key: 'size', label: 'Größe', short: true, notFoundButton: false };
const CATEGORIES = [
  { _id: 'clothes', label: 'Kleidung', fieldList: [SIZE] },
  { _id: 'jackets', label: 'Jacken', parentCategory: 'clothes', fieldList: [SIZE] },
  { _id: 'toys', label: 'Spielzeug', fieldList: [] },
] as unknown as Doc<'categories'>[];

const importProducts = vi.hoisted(() => vi.fn());
vi.mock('../../../../lib/api/react', () => ({
  useQuery: () => CATEGORIES,
  useMutation: () => importProducts,
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const onOpenChange = vi.fn();
const choose = (content: string) => {
  render(<MyItemsImportDialog open onOpenChange={onOpenChange} />);
  fireEvent.change(screen.getByLabelText('Excel- oder CSV-Datei'), {
    target: { files: [new File([content], 'liste.csv', { type: 'text/csv' })] },
  });
};
const LIST =
  'Titel;Preis;Größe;Kategorie\nJacke rot;12,50;104;Jacken\nBall;x;;Spielzeug\nPuzzle;3;;Spielzeug\nHose;4;92;Kleidung\n';

describe('MyItemsImportDialog', () => {
  beforeEach(() => {
    importProducts.mockReset();
    onOpenChange.mockReset();
  });

  it('imports the ticked rows only and says why others cannot', async () => {
    importProducts.mockResolvedValue(1);
    choose(LIST);
    expect(await screen.findByText('Zeile 3: Preis „x“ ist keine Zahl')).toBeVisible();
    expect(
      screen.getByText('Zeile 5: „Kleidung“ hat Unterkategorien. Nimm eine davon.')
    ).toBeVisible();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Puzzle' }));
    fireEvent.click(screen.getByRole('button', { name: '1 Artikel importieren' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(importProducts).toHaveBeenCalledWith({
      requestId: expect.any(String),
      items: [
        {
          title: 'Jacke rot',
          description: '',
          condition: 'good',
          productCategory: 'jackets',
          price: 12.5,
          attributes: { size: '104' },
        },
      ],
    });
  });

  it('sends the same request again after a failure, another one for other rows', async () => {
    importProducts.mockRejectedValue(new Error('offline'));
    choose(LIST);
    const submit = async (name: string, calls: number) => {
      const button = await screen.findByRole('button', { name });
      await waitFor(() => expect(button).toBeEnabled());
      fireEvent.click(button);
      await waitFor(() => expect(importProducts).toHaveBeenCalledTimes(calls));
    };
    await submit('2 Artikel importieren', 1);
    await submit('2 Artikel importieren', 2);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '2 Artikel importieren' })).toBeEnabled()
    );
    fireEvent.click(screen.getByRole('checkbox', { name: 'Puzzle' }));
    await submit('1 Artikel importieren', 3);
    const ids = importProducts.mock.calls.map(([args]) => args.requestId);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('creates nothing when it is cancelled', async () => {
    choose(LIST);
    fireEvent.click(await screen.findByRole('button', { name: 'Abbrechen' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(importProducts).not.toHaveBeenCalled();
  });

  it('points out repeated rows and unticks them on request (#494)', async () => {
    choose('Titel;Preis;Kategorie\nBall;3;Spielzeug\nBall;3;Spielzeug\nPuzzle;0;Spielzeug\n');
    expect(await screen.findByText('Wie Zeile 2')).toBeVisible();
    expect(screen.getByText('Zu verschenken')).toBeVisible();
    expect(screen.getByRole('button', { name: '3 Artikel importieren' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Doppelte abwählen' }));
    expect(screen.getByRole('button', { name: '2 Artikel importieren' })).toBeEnabled();
    expect(screen.queryByText(/steht schon weiter oben/)).toBeNull();
  });

  it('names the missing column instead of a problem per row (#494)', async () => {
    choose('Was;Kosten\nBall;3\nPuzzle;4\n');
    expect(await screen.findByText(/Es fehlt eine Spalte für: Titel, Preis/)).toBeVisible();
    expect(screen.queryByText(/Titel fehlt oder ist kürzer/)).toBeNull();
    expect(screen.getByRole('button', { name: /importieren/ })).toBeDisabled();
  });

  it('says so when the file has no columns at all (#494)', async () => {
    choose('Ball 3 Euro\nPuzzle 4 Euro\n');
    expect(await screen.findByText(/Die Datei hat nur eine Spalte/)).toBeVisible();
    expect(screen.queryByText(/Titel fehlt oder ist kürzer/)).toBeNull();
  });

  it('takes the example file as it is', async () => {
    choose(toCsv(itemSampleRows(CATEGORIES)));
    expect(await screen.findByRole('button', { name: '2 Artikel importieren' })).toBeEnabled();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
