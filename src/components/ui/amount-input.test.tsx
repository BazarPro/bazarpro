import { act, fireEvent, render, screen } from '@testing-library/react';
import { FormProvider, useForm, type UseFormReturn } from 'react-hook-form';
import { describe, expect, it } from 'vitest';
import { AmountInput } from './amount-input';

let form: UseFormReturn<{ price: number | undefined }>;
function Form({ price }: { price?: number }) {
  form = useForm({ defaultValues: { price } });
  return (
    <FormProvider {...form}>
      <AmountInput name="price" aria-label="Preis" />
    </FormProvider>
  );
}
/** One key after the other, like a person */
const type = (text: string) => {
  for (const key of text) fireEvent.change(field(), { target: { value: field().value + key } });
};
const field = () => screen.getByLabelText<HTMLInputElement>('Preis');

describe('AmountInput', () => {
  it.each([
    ['12,50', 12.5],
    ['12.50', 12.5],
    ['12,5', 12.5],
    ['1.250', 1250],
    ['1.250,50', 1250.5],
    [',5', 0.5],
    ['0', 0],
  ])('takes %s typed key by key', (typed, value) => {
    render(<Form />);
    type(typed);
    expect(field().value).toBe(typed);
    expect(form.getValues('price')).toBe(value);
  });

  it('keeps out what is no amount, and shows what counts after leaving the field', () => {
    render(<Form />);
    type('a-12,555');
    expect(field().value).toBe('12,55');
    fireEvent.change(field(), { target: { value: '12,5 €' } });
    fireEvent.blur(field());
    expect(field().value).toBe('12,50');
    fireEvent.change(field(), { target: { value: '' } });
    expect(form.getValues('price')).toBeNaN();
    type(',');
    fireEvent.blur(field());
    expect(field().value).toBe('');
  });

  it('follows the form: stored values and a reset', () => {
    render(<Form price={7.5} />);
    expect(field().value).toBe('7,50');
    act(() => form.setValue('price', 20));
    expect(field().value).toBe('20');
    act(() => form.reset({ price: NaN }));
    expect(field().value).toBe('');
  });

  it('is empty again when the form starts over', () => {
    render(<Form />);
    type('5');
    act(() => form.reset({ price: undefined }));
    expect(field().value).toBe('');
  });
});
