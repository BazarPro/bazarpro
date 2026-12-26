import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Doc } from '../../lib/api/types';
import { ValidateProfileInformation } from './ValidateProfileInformation';

const update = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('../../lib/api/react', () => ({ useMutation: () => update }));

const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

function renderAddressStep(country?: string) {
  render(
    <ValidateProfileInformation
      missingProfileData={['street', 'zipCode', 'city', 'country']}
      user={{ country } as Doc<'users'>}
    />
  );
  fill('Straße und Hausnummer', 'Kirchstraße 12');
  fill('Ort', 'Bregenz');
}

describe('ValidateProfileInformation', () => {
  beforeEach(() => update.mockClear());

  it('preselects Germany and checks the postal code by the chosen country', async () => {
    renderAddressStep();
    expect(screen.getByLabelText('Land')).toHaveValue('DE');
    fill('Postleitzahl', '6900');
    fireEvent.click(screen.getByRole('button', { name: 'Adresse speichern' }));
    expect(await screen.findByText('Ungültige Postleitzahl für dieses Land')).toBeVisible();
    expect(update).not.toHaveBeenCalled();

    fill('Land', 'AT');
    fireEvent.click(screen.getByRole('button', { name: 'Adresse speichern' }));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith({
        street: 'Kirchstraße 12',
        city: 'Bregenz',
        zipCode: '6900',
        country: 'AT',
      })
    );
  });

  it('names a first name that is too long instead of cutting it', async () => {
    const tooLong = 'Anna'.repeat(13);
    const saved = 'Maximiliane'.repeat(5);
    render(
      <ValidateProfileInformation
        missingProfileData={['firstName', 'phone']}
        user={{ lastName: saved } as Doc<'users'>}
      />
    );
    expect(screen.getByLabelText('Vorname')).not.toHaveAttribute('maxlength');
    fill('Vorname', tooLong);
    fill('Telefonnummer', '0123456789');
    fireEvent.click(screen.getByRole('button', { name: 'Weiter' }));
    // Only once: the last name was saved before the limit existed
    expect(await screen.findAllByText(/je höchstens 50 Zeichen/)).toHaveLength(1);
    expect(update).not.toHaveBeenCalled();

    fill('Vorname', 'Anna');
    fireEvent.click(screen.getByRole('button', { name: 'Weiter' }));
    await waitFor(() => expect(update).toHaveBeenCalled());
  });

  it('keeps a country typed into an older profile', () => {
    renderAddressStep('United Kingdom');
    expect(screen.getByLabelText('Land')).toHaveValue('United Kingdom');
  });

  it('keeps the address typed before the answer to the step before arrives', async () => {
    let answer = () => {};
    update.mockReturnValueOnce(
      new Promise<undefined>((resolve) => (answer = () => resolve(undefined)))
    );
    const user = { firstName: 'Test', lastName: 'User', country: 'DE' } as Doc<'users'>;
    const address = ['street', 'zipCode', 'city'];
    const { rerender } = render(
      <ValidateProfileInformation user={user} missingProfileData={['phone', ...address]} />
    );
    fill('Telefonnummer', '0123456789');
    fireEvent.click(screen.getByRole('button', { name: 'Weiter' }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));

    // The live update is faster than the answer and already shows the address
    rerender(
      <ValidateProfileInformation
        user={{ ...user, phone: '0123456789' }}
        missingProfileData={address}
      />
    );
    fill('Straße und Hausnummer', 'Musterstraße 1');
    await act(async () => answer());

    await screen.findByRole('button', { name: 'Adresse speichern' });
    expect(screen.getByLabelText('Straße und Hausnummer')).toHaveValue('Musterstraße 1');
  });
});
