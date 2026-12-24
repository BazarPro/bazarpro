import { fireEvent, render, screen, within } from '@testing-library/react';
import { FormProvider, useForm } from 'react-hook-form';
import { expect, it, vi } from 'vitest';
import type { ProofSettings } from '../../../../shared/eventFeatures';
import { getFunctionName } from '../../../../lib/api/functions';
import { EditEventFeatures } from './EditEventFeatures';

const list = [
  { _id: 'bikes', label: 'Fahrräder' },
  { _id: 'cargo', label: 'Lastenräder', parentCategory: 'bikes' },
  { _id: 'kids', label: 'Kinderräder', parentCategory: 'bikes' },
  { _id: 'toys', label: 'Spielzeug' },
];
vi.mock('../../../../lib/api/react', () => ({
  useQuery: (fn: unknown) =>
    getFunctionName(fn as never) === 'categories.getAllCategories' ? list : [],
  useMutation: () => vi.fn(),
}));
// Radix checkboxes and switches measure themselves; jsdom has no ResizeObserver
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

let proofs: ProofSettings;
function Form({ mode = 'off' as ProofSettings['mode'] }) {
  const methods = useForm({
    defaultValues: {
      categories: ['bikes'],
      features: {
        purchaseProofs: {
          mode,
          minimum: 250 as number | null,
          categories: [] as string[],
          address: false,
          contact: false,
        },
      },
    },
  });
  proofs = methods.watch('features.purchaseProofs');
  return (
    <FormProvider {...methods}>
      <EditEventFeatures parts={['items']} />
    </FormProvider>
  );
}

it('switches proofs on and off and remembers for which items', () => {
  render(<Form mode="all" />);
  const toggle = screen.getByRole('checkbox', { name: 'Kaufnachweise' });
  expect(toggle).toBeChecked();
  fireEvent.click(toggle);
  expect(proofs.mode).toBe('off');
  expect(screen.queryByLabelText('Für welche Artikel?')).not.toBeInTheDocument();
  fireEvent.click(toggle);
  expect(proofs.mode).toBe('all');
});

it('starts with proofs on request', () => {
  render(<Form />);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Kaufnachweise' }));
  expect(proofs.mode).toBe('request');
});

it('offers the categories of the bazaar, a main category for all below it', () => {
  render(<Form mode="suggest" />);
  const group = within(screen.getByRole('group', { name: 'Immer bei diesen Kategorien' }));
  expect(group.queryByLabelText('Spielzeug')).not.toBeInTheDocument();
  expect(group.queryByLabelText('Lastenräder')).not.toBeInTheDocument();
  fireEvent.click(group.getByLabelText('Fahrräder'));
  expect(proofs.categories).toEqual(['bikes']);
  fireEvent.click(group.getByRole('button', { name: 'Unterkategorien von Fahrräder' }));
  fireEvent.click(group.getByLabelText('Kinderräder'));
  expect(proofs.categories).toEqual(['cargo']);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Anschrift des Verkäufers aufnehmen' }));
  expect(proofs.address).toBe(true);
});
