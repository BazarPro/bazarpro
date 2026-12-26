import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import type { Id, SourceSeller } from '../../lib/api/types';
import { SellerPicker } from './SellerPicker';

const person = (name: string, number: number, rest: Partial<SourceSeller> = {}) =>
  ({ userId: name, name, number, active: true, ...rest }) as SourceSeller;

const PEOPLE = [
  person('Anna', 1),
  person('Bea', 2, { conflict: 'numberTaken' }),
  person('Cem', 3, { conflict: 'known' }),
  person('Dana', 4, { conflict: 'excluded' }),
  person('Emil', 5, { active: false }),
];
const WITHOUT_EMAIL = person('Frida', 6, { withoutAccount: true, conflict: 'numberTaken' });

function Picker({
  numbered = true,
  places,
  people = PEOPLE,
}: {
  numbered?: boolean;
  places?: number;
  people?: SourceSeller[];
}) {
  const [value, setValue] = useState(new Set<Id<'users'>>());
  return (
    <SellerPicker
      people={people}
      value={value}
      onChange={setValue}
      numbered={numbered}
      places={places}
    />
  );
}

describe('SellerPicker', () => {
  it('names conflicts and leaves out who cannot come', () => {
    render(<Picker places={1} />);
    fireEvent.click(screen.getByRole('button', { name: 'Alle (3)' }));
    expect(screen.getByRole('checkbox', { name: /Anna/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Cem/ })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: /Dana/ })).not.toBeChecked();
    expect(screen.getByText('Nummer schon vergeben, bekommt eine neue')).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent(
      '3 ausgewählt · noch 1 Platz frei · 1 mit neuer Nummer'
    );
  });

  it('chooses who handed something in, and single people', () => {
    render(<Picker />);
    fireEvent.click(screen.getByRole('button', { name: 'Mit Artikeln (2)' }));
    expect(screen.getByRole('checkbox', { name: /Emil/ })).not.toBeChecked();
    fireEvent.click(screen.getByRole('checkbox', { name: /Emil/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Anna/ }));
    expect(screen.getByRole('status')).toHaveTextContent('2 ausgewählt');
  });

  it('says nothing of numbers where the labels do not show them', () => {
    render(<Picker numbered={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Alle (3)' }));
    expect(screen.queryByText(/Nummer/)).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent(/^3 ausgewählt$/);
  });

  it('says who comes along without an account', () => {
    render(<Picker people={[WITHOUT_EMAIL]} />);
    expect(screen.getByRole('checkbox', { name: /Frida/ })).toBeEnabled();
    expect(
      screen.getByText(
        'Nummer schon vergeben, bekommt eine neue · Ohne E-Mail: kommt als Verkäufer ohne Konto mit'
      )
    ).toBeVisible();
  });
});
