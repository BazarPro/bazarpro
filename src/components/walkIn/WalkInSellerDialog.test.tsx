import type { ComponentProps } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getFunctionName } from '../../lib/api/functions';
import type { FunctionReference, Id, VendorWithCalculations } from '../../lib/api/types';
import { WalkInSellerDialog } from './WalkInSellerDialog';

const state = vi.hoisted(() => ({ features: {} as object, create: vi.fn(), update: vi.fn() }));
vi.mock('../../lib/api/react', () => ({
  useMutation: (ref: FunctionReference<'mutation'>) =>
    getFunctionName(ref) === 'walkInSellers.createWalkInSeller' ? state.create : state.update,
  useQuery: () => ({ _id: 'e1', features: state.features }),
}));
vi.mock('../../lib/offlineMode', () => ({ useDisconnected: () => false }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const ERIKA = {
  _id: 'v1',
  name: 'Erika Muster',
  firstName: 'Erika',
  lastName: 'Muster',
  contactEmail: 'erika@example.de',
  sellerNumber: 7,
  managedByEventId: 'e1',
} as unknown as VendorWithCalculations;

const dialog = (
  seller?: VendorWithCalculations,
  props: Partial<ComponentProps<typeof WalkInSellerDialog>> = {}
) =>
  render(
    <WalkInSellerDialog
      eventId={'e1' as Id<'events'>}
      seller={seller}
      {...props}
      withContact={!seller}
      open
      onOpenChange={vi.fn()}
    />
  );
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  state.features = {};
  state.create.mockReset().mockResolvedValue('v1');
  state.update.mockReset().mockResolvedValue(null);
});

describe('WalkInSellerDialog (#473)', () => {
  it('needs the address where the bazaar proves who sold what', async () => {
    state.features = { fixedSellerData: true };
    dialog();
    type(/^Vorname/, 'Erika');
    type(/^Nachname/, 'Muster');
    expect(screen.getByRole('button', { name: 'Anlegen' })).toBeDisabled();
    type('Straße und Hausnummer *', 'Weg 1');
    type('Postleitzahl *', '89073');
    type('Ort *', 'Ulm');
    fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }));
    await waitFor(() =>
      expect(state.create).toHaveBeenCalledWith(
        expect.objectContaining({ street: 'Weg 1', zipCode: '89073', city: 'Ulm', country: 'DE' })
      )
    );
  });

  it('asks for the address elsewhere, but does not need it', () => {
    dialog();
    type(/^Vorname/, 'Erika');
    type(/^Nachname/, 'Muster');
    expect(screen.getByLabelText('Straße und Hausnummer')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Anlegen' })).toBeEnabled();
  });

  it('points out a seller from outside the region and private sellers, without stopping', () => {
    state.features = { allowedPostalCodes: { DE: ['89'] }, privateSellersOnly: true };
    dialog();
    type(/^Vorname/, 'Erika');
    type(/^Nachname/, 'Muster');
    expect(screen.getByText(/verkaufen nur Privatleute/)).toBeInTheDocument();
    type('Postleitzahl', '89073');
    expect(screen.queryByText(/außerhalb der Region/)).toBeNull();
    type('Postleitzahl', '10115');
    expect(screen.getByText(/außerhalb der Region/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Anlegen' })).toBeEnabled();
  });

  it('sends only what was changed: a helper may not see phone and mail', async () => {
    state.features = { fixedSellerData: true };
    dialog(ERIKA);
    expect(screen.queryByLabelText('Telefon')).toBeNull();
    type('Straße und Hausnummer *', 'Weg 1');
    type('Postleitzahl *', '89073');
    type('Ort *', 'Ulm');
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(state.update).toHaveBeenCalledWith({
        eventId: 'e1',
        sellerId: 'v1',
        street: 'Weg 1',
        zipCode: '89073',
        city: 'Ulm',
      })
    );
  });
});

describe('somebody who is there already', () => {
  it('is pointed out and can be opened instead', () => {
    const onOpenSeller = vi.fn();
    dialog(undefined, { vendors: [ERIKA], onOpenSeller });
    expect(screen.queryByText('Gibt es diese Person schon?')).toBeNull();
    type(/^Vorname/, 'erika ');
    type(/^Nachname/, 'MUSTER');
    expect(screen.getByText('Gibt es diese Person schon?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Trotzdem anlegen' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Erika Muster öffnen' }));
    expect(onOpenSeller).toHaveBeenCalledWith('v1');
    expect(state.create).not.toHaveBeenCalled();
  });

  it('may still be somebody else of the same name', async () => {
    const onCreated = vi.fn();
    state.create.mockResolvedValue('v2');
    dialog(undefined, { vendors: [ERIKA], onCreated });
    type(/^Vorname/, 'Erika');
    type(/^Nachname/, 'Muster');
    fireEvent.click(screen.getByRole('button', { name: 'Trotzdem anlegen' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('v2'));
  });
});

it('starts with the name that was searched for', () => {
  dialog(undefined, { initialName: 'Anna Lena Beispiel' });
  expect(screen.getByLabelText(/^Vorname/)).toHaveValue('Anna Lena');
  expect(screen.getByLabelText(/^Nachname/)).toHaveValue('Beispiel');
});
