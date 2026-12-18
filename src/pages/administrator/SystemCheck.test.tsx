import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { getFunctionName } from '../../lib/api/functions';
import { SystemCheck } from './SystemCheck';

const check = vi.hoisted(() => vi.fn());
const send = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api/react', () => ({
  useConnected: () => true,
  useMutation: (ref: unknown) => (getFunctionName(ref) === 'instance.checkSystem' ? check : send),
}));

it('guides a new association and exports the results without recipient data', async () => {
  check.mockResolvedValue({ database: true, storage: true, smtp: true, sumup: false, oidc: false });
  send.mockResolvedValue(true);
  render(<SystemCheck mode="single" configured={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Weiter' }));
  expect(screen.getByText(/2\/3/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'System prüfen' }));
  const link = await screen.findByRole('link', { name: 'Bericht herunterladen' });
  const data = JSON.parse(decodeURIComponent(link.getAttribute('href')!.split(',')[1]));
  expect(data).toMatchObject({
    mode: 'single',
    database: true,
    storage: true,
    websocket: true,
    smtp: true,
  });
  fireEvent.click(screen.getByRole('button', { name: 'Testmail an mich' }));
  expect(await screen.findByText(/Mailserver hat/)).toBeInTheDocument();
  expect(send).toHaveBeenCalledWith({});
});
