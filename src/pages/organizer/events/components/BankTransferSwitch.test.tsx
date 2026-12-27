import { fireEvent, render, screen } from '@testing-library/react';
import { FormProvider, useForm } from 'react-hook-form';
import { expect, it, vi } from 'vitest';
import { EditEventFeatures } from './EditEventFeatures';

vi.mock('../../../../lib/api/react', () => ({ useQuery: () => [], useMutation: () => vi.fn() }));
// Radix switches measure themselves; jsdom has no ResizeObserver
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

function Form() {
  const methods = useForm({ defaultValues: { features: { bankTransfer: false } } });
  return (
    <FormProvider {...methods}>
      <EditEventFeatures parts={['sale']} />
    </FormProvider>
  );
}

it('offers transfers, but not at a direct sale, where nothing is paid out', () => {
  render(<Form />);
  const transfer = screen.getByRole('checkbox', { name: 'Auszahlung per Überweisung' });
  fireEvent.click(transfer);
  expect(transfer).toBeChecked();
  fireEvent.click(screen.getByRole('checkbox', { name: /^Direktverkauf/ }));
  expect(transfer).toBeDisabled();
  expect(transfer).not.toBeChecked();
  // The same goes for rounding the payouts
  expect(screen.getAllByText('Beim Direktverkauf gibt es nichts auszuzahlen.')).toHaveLength(2);
});
