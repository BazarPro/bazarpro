import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { it, expect, vi } from 'vitest';
import { PurchaseProofPage } from './PurchaseProofPage';
import { getFunctionName } from '../lib/api/functions';
import { savePdf } from '../lib/saveFile';

// Radix checkboxes measure themselves; jsdom has no ResizeObserver
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const open = vi.fn().mockResolvedValue([
  {
    id: 'sale',
    title: 'Rad',
    price: 300,
    seller: 'Verena Muster',
    attributes: [],
    contact: true,
    event: 'Basar',
    soldAt: 1730000000000,
  },
]);
const share = vi.fn().mockResolvedValue(true);
vi.mock('../lib/api/react', () => ({
  useMutation: (fn: unknown) => (getFunctionName(fn) === 'purchases.openProofs' ? open : share),
}));
vi.mock('../lib/saveFile', () => ({ savePdf: vi.fn() }));

it('keeps PDF edits local and requires fresh consent after editing', async () => {
  render(
    <MemoryRouter initialEntries={['/proof#secret']}>
      <PurchaseProofPage />
    </MemoryRouter>
  );
  await screen.findByText('Rad');
  expect(open).toHaveBeenCalledWith({ token: 'secret' });
  const tick = screen.getByRole('checkbox');
  const send = screen.getByText('Daten an Verkäufer senden');
  expect(tick).not.toBeChecked();
  fireEvent.change(screen.getByLabelText('Vor- und Nachname'), { target: { value: 'Eva' } });
  fireEvent.click(tick);
  fireEvent.change(screen.getByLabelText('E-Mail-Adresse'), {
    target: { value: 'eva@example.org' },
  });
  expect(send).toBeDisabled();
  fireEvent.click(screen.getByText('Kaufnachweis als PDF'));
  await waitFor(() =>
    expect(savePdf).toHaveBeenCalledWith(expect.anything(), 'Kaufnachweis-sale.pdf')
  );
  expect(share).not.toHaveBeenCalled();
  fireEvent.click(tick);
  fireEvent.click(send);
  await screen.findByText('Daten wurden freigegeben.');
  expect(share).toHaveBeenCalledWith({
    token: 'secret',
    purchaseId: 'sale',
    consent: true,
    name: 'Eva',
    email: 'eva@example.org',
    address: '',
  });
  fireEvent.submit(screen.getByLabelText('Vor- und Nachname').closest('form')!);
  expect(share).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText('Einwilligung widerrufen'));
  expect(share).toHaveBeenCalledTimes(1);
  fireEvent.click(
    within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Einwilligung widerrufen' })
  );
  await screen.findByText('Einwilligung widerrufen.');
  expect(share).toHaveBeenLastCalledWith({ token: 'secret', purchaseId: 'sale', consent: false });
});

it('retries a failed request without calling the link expired', async () => {
  open.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  render(
    <MemoryRouter initialEntries={['/proof#secret']}>
      <PurchaseProofPage />
    </MemoryRouter>
  );
  fireEvent.click(await screen.findByText('Erneut versuchen'));
  await screen.findByText('Rad');
  expect(open).toHaveBeenLastCalledWith({ token: 'secret' });
});
