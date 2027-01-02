import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import type { Id } from '../../lib/api/types';
import { downloadLabels } from '../../lib/productQRCodePdf';
import { ProductQRCodeDialog } from './ProductQRCodeDialog';

const client = vi.hoisted(() => ({
  query: async () => ({ format: 'small', labels: [{ productId: 'p', title: 'Body' }] }),
}));
vi.mock('../../lib/api/react', () => ({
  useApiClient: () => client,
  useQuery: () => undefined,
}));
vi.mock('../../lib/productQRCodePdf', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/productQRCodePdf')>()),
  downloadLabels: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const id = '0199f2a4-7c1e-7b3a-9d2e-5f6a7b8c9d0e' as Id<'products'>;

function renderDialog() {
  render(<ProductQRCodeDialog open onOpenChange={() => {}} productId={id} productTitle="Body" />);
}

const download = async () => {
  const button = await screen.findByRole('button', { name: 'PDF herunterladen' });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
};

describe('ProductQRCodeDialog', () => {
  it('prints the label of the item through the print dialog, with a start place', async () => {
    vi.mocked(downloadLabels).mockResolvedValue(1);
    renderDialog();
    expect(screen.getByText(new RegExp(`/products/view/${id}$`))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Etikett als PDF' }));
    fireEvent.change(await screen.findByLabelText('Erstes freies Feld auf dem Bogen'), {
      target: { value: '3' },
    });
    await download();
    // Without a bazaar: the backend takes the item's current or next one
    await waitFor(() =>
      expect(downloadLabels).toHaveBeenCalledWith(
        client,
        [expect.objectContaining({ format: 'small', startAt: 3 })],
        undefined
      )
    );
  });

  it('shows why the label could not be made', async () => {
    vi.mocked(downloadLabels).mockRejectedValue(new Error('offline'));
    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Etikett als PDF' }));
    await download();
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });
});
