import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FormProvider, useForm } from 'react-hook-form';
import type { FeeLock } from '../../../../lib/sellerFees';
import { EditEventFeeGroups, type FeeGroupForm } from './EditEventFeeGroups';

let current: FeeGroupForm[] = [];
let plan = false;
const members: FeeGroupForm = {
  id: 'members',
  label: 'Vereinsmitglieder',
  commission: 5,
  intakeFee: 1,
  maxFeesPerSeller: 15,
  maxItemsPerSeller: 30,
  assignment: 'selfDeclared',
  proofHint: 'Ausweis zeigen',
};

// One object for every render: a new one each time would reset the form again and again
const LABEL_ERROR = {
  features: { feeGroups: [{ label: { type: 'custom', message: 'Name fehlt' } }] },
};

function Form({
  groups = [] as FeeGroupForm[],
  feeLock = null as FeeLock,
  registeredIds = [] as string[],
  error = false,
  volunteerPlan = true,
}) {
  const methods = useForm({
    defaultValues: {
      commission: 10,
      features: { maxFeesPerSeller: 20, maxItemsPerSeller: 20, feeGroups: groups, volunteerPlan },
    },
    errors: error ? LABEL_ERROR : undefined,
  });
  current = methods.watch('features.feeGroups');
  plan = methods.watch('features.volunteerPlan');
  return (
    <FormProvider {...methods}>
      <EditEventFeeGroups feeLock={feeLock} registeredIds={registeredIds} />
    </FormProvider>
  );
}

describe('EditEventFeeGroups', () => {
  it("adds a group with the bazaar's commission and opens it", () => {
    render(<Form />);
    expect(screen.getByText(/Alle Verkäufer zahlen dieselben Gebühren/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Gebührengruppe hinzufügen' }));
    expect(screen.getByText('Neue Gruppe')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('wie Basar (20,00 €)')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('wie Basar (20)')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Name der Gruppe'), { target: { value: 'Vorstand' } });
    fireEvent.change(screen.getByLabelText('Wer gehört dazu?'), { target: { value: 'manual' } });
    expect(current[0]).toMatchObject({ label: 'Vorstand', commission: 10, assignment: 'manual' });
    // Whom the organizer puts in brings no proof
    expect(screen.queryByLabelText('Nachweis (optional)')).not.toBeInTheDocument();
  });

  it('lets helpers pay less in one way only: by role or by finished shifts', () => {
    render(<Form groups={[members]} volunteerPlan={false} />);
    const question = screen.getByLabelText('Zahlen Helfer weniger Gebühren?');
    expect(question).toHaveValue('none');
    fireEvent.change(question, { target: { value: 'helpers' } });
    expect(current[1]).toMatchObject({ label: 'Helfer', commission: 5, assignment: 'helpers' });
    // Whom it applies to is said by the question
    expect(screen.queryByLabelText('Wer gehört dazu?')).not.toBeInTheDocument();
    expect(plan).toBe(false);

    fireEvent.change(question, { target: { value: 'shifts' } });
    // Finished shifts need the volunteer plan
    expect(plan).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Stufe hinzufügen' }));
    expect(current.map((group) => group.assignment)).toEqual(['selfDeclared', 'shifts', 'shifts']);
    expect(current[2]).toMatchObject({ minimum: 2, commission: 2, supplies: false });
    fireEvent.change(screen.getAllByLabelText('Ab')[1], { target: { value: '3' } });
    fireEvent.change(screen.getAllByLabelText('Was zählt')[1], { target: { value: 'true' } });
    expect(current[2]).toMatchObject({ minimum: 3, supplies: true });
    fireEvent.click(screen.getAllByRole('button', { name: 'Stufe entfernen' })[0]);
    expect(current).toHaveLength(2);

    fireEvent.change(question, { target: { value: 'none' } });
    expect(current).toEqual([members]);
  });

  it('keeps the lower fees for helpers sellers registered with', () => {
    const step = { ...members, id: 'one', assignment: 'shifts' as const, minimum: 1 };
    render(<Form groups={[step]} feeLock="sellers" registeredIds={['one']} />);
    expect(screen.getByLabelText('Zahlen Helfer weniger Gebühren?')).toBeDisabled();
    expect(screen.getByLabelText('Ab')).toHaveValue(1);
    expect(screen.getByLabelText('Was zählt')).toBeDisabled();
    // Steps are no fee groups
    expect(screen.getByText(/Alle Verkäufer zahlen dieselben Gebühren/)).toBeInTheDocument();
  });

  it('shows a group in short and removes it', () => {
    render(<Form groups={[members]} />);
    expect(
      screen.getByText(
        '5 % Provision statt 10 % · 1,00 € pro Artikel · höchstens 15,00 € Gebühren · bis zu 30 Artikel · Angabe bei der Anmeldung'
      )
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Vereinsmitglieder/ }));
    expect(screen.getByLabelText('Nachweis (optional)')).toHaveValue('Ausweis zeigen');
    fireEvent.click(screen.getByRole('button', { name: 'Gruppe entfernen' }));
    expect(current).toEqual([]);
  });

  it('keeps a group sellers registered with', () => {
    render(<Form groups={[members]} feeLock="sellers" registeredIds={['members']} />);
    fireEvent.click(screen.getByRole('button', { name: /Vereinsmitglieder/ }));
    expect(screen.getByRole('button', { name: 'Gruppe entfernen' })).toBeDisabled();
    expect(screen.getByLabelText('Wer gehört dazu?')).toBeDisabled();
    expect(
      screen.getByText(/Verkäufer haben sich mit dieser Gruppe angemeldet/)
    ).toBeInTheDocument();
  });

  it('is fixed while the bazaar runs and opens a group with an error', () => {
    const noFees = {
      ...members,
      intakeFee: NaN,
      maxFeesPerSeller: NaN,
      maxItemsPerSeller: NaN,
      label: '',
    };
    render(<Form groups={[noFees]} feeLock="running" error />);
    expect(
      screen.queryByRole('button', { name: 'Gebührengruppe hinzufügen' })
    ).not.toBeInTheDocument();
    expect(screen.getByText('Name fehlt')).toBeInTheDocument();
    expect(
      screen.getByText('5 % Provision statt 10 % · Angabe bei der Anmeldung')
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Provision')).toHaveAttribute('readonly');
  });
});
