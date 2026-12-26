import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getFunctionName } from '../../lib/api/functions';
import { BazaarAlertDialog } from './BazaarAlertDialog';

const mutations = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock('../../lib/api/react', () => ({
  useMutation: (fn: unknown) => (args: unknown) => mutations.run(getFunctionName(fn), args),
}));

// Radix radio buttons measure themselves; jsdom has no ResizeObserver
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const close = vi.fn();
const field = () => screen.getByLabelText('PLZ oder Ort');

describe('mails about new registrations nearby (#445)', () => {
  beforeEach(() => {
    mutations.run.mockReset().mockResolvedValue(null);
    close.mockReset();
  });

  it('takes over the search and saves only on request', async () => {
    render(
      <BazaarAlertDialog
        open
        onOpenChange={close}
        alert={null}
        searched={{ place: '89073', radiusKm: 50, here: false }}
      />
    );
    expect(field()).toHaveValue('89073');
    expect(mutations.run).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'E-Mails einschalten' }));
    await waitFor(() => expect(close).toHaveBeenCalledWith(false));
    expect(mutations.run).toHaveBeenCalledWith('bazaarAlerts.save', {
      place: '89073',
      radiusKm: 50,
      interest: 'both',
    });
  });

  it('never takes over the location of the device', () => {
    render(
      <BazaarAlertDialog
        open
        onOpenChange={close}
        alert={null}
        searched={{ place: '', radiusKm: 25, here: true }}
      />
    );
    expect(field()).toHaveValue('');
    expect(screen.getByText(/Deinen Standort speichern wir nicht/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'E-Mails einschalten' })).toBeDisabled();
  });

  it('changes or removes a saved place', async () => {
    render(
      <BazaarAlertDialog
        open
        onOpenChange={close}
        alert={{ place: 'Ulm', radiusKm: 10, interest: 'sell', enabled: true }}
        searched={{ place: 'Hamburg', radiusKm: 100, here: false }}
      />
    );
    expect(field()).toHaveValue('Ulm');
    expect(screen.getByLabelText('Umkreis')).toHaveValue('10');
    expect(screen.getByRole('button', { name: 'Speichern' })).toBeEnabled();
    expect(screen.getByRole('radio', { name: 'Verkaufen' })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Nicht mehr benachrichtigen' }));
    await waitFor(() => expect(close).toHaveBeenCalledWith(false));
    expect(mutations.run).toHaveBeenCalledWith('bazaarAlerts.remove', {});
  });

  it('stays open with the reason when the place is unknown', async () => {
    mutations.run.mockRejectedValue(new Error('x'));
    render(<BazaarAlertDialog open onOpenChange={close} alert={null} />);
    fireEvent.change(field(), { target: { value: 'Nirgendwo' } });
    fireEvent.click(screen.getByRole('button', { name: 'E-Mails einschalten' }));
    await waitFor(() => expect(field()).toBeInvalid());
    expect(close).not.toHaveBeenCalled();
  });
});
