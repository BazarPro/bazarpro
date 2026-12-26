import { act, fireEvent, render, screen } from '@testing-library/react';
import { FormProvider, useForm, type UseFormReturn } from 'react-hook-form';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useQuery } from '../../../../lib/api/react';
import { preload, recognize } from '../../../../lib/photoSuggestions/recognize';
import { VOCABULARY } from '../../../../lib/photoSuggestions/vocabulary';
import { MyProductPhotoSuggestions } from './MyProductPhotoSuggestions';

// jsdom has no createImageBitmap; without it the suggestions stay hidden
vi.hoisted(() => {
  globalThis.createImageBitmap = (() => Promise.reject(new Error('unused'))) as never;
});
vi.mock('../../../../lib/api/react', () => ({
  useQuery: vi.fn(),
  useQueryResult: () => ({ value: flags, loading: false }),
}));
vi.mock('../../../../lib/photoSuggestions/recognize', () => ({
  recognize: vi.fn(),
  preload: vi.fn(),
}));

const CATEGORIES = [
  { _id: 'toys', label: 'Spielzeug', translations: { en: 'Toys' } },
  { _id: 'plush', label: 'Puppen & Plüsch', translations: { en: 'Dolls & plush' } },
];

/** Probabilities with the given titles likely, in the vocabulary's order */
function probs(likely: Record<string, number>) {
  return VOCABULARY.map((entry) => likely[entry.title] ?? 0);
}

type Values = { title: string; categoryId: string; imageFiles: File[] };
let form: UseFormReturn<Values>;

function Form({
  title = '',
  ...props
}: {
  title?: string;
  fixed?: boolean;
  bazaars?: { categories: string[] }[];
}) {
  form = useForm<Values>({ defaultValues: { title, categoryId: '', imageFiles: [] } });
  return (
    <FormProvider {...form}>
      <MyProductPhotoSuggestions {...props} />
    </FormProvider>
  );
}

let flags: Record<string, boolean> = {};

const photo = new File(['x'], 'teddy.jpg', { type: 'image/jpeg' });
const addPhoto = () => act(() => form.setValue('imageFiles', [photo]));

const saveData = (on: boolean) =>
  Object.defineProperty(navigator, 'connection', { value: { saveData: on }, configurable: true });

describe('suggestions from the photo', () => {
  beforeEach(() => {
    localStorage.clear();
    saveData(false);
    vi.mocked(preload).mockReset();
    flags = {};
    vi.mocked(useQuery).mockReturnValue(CATEGORIES);
    vi.mocked(recognize)
      .mockReset()
      .mockResolvedValue(probs({ Kuscheltier: 0.8, Puppe: 0.1 }));
  });

  it('says what a photo is good for before the first one, where photos come first', async () => {
    function First() {
      form = useForm<Values>({ defaultValues: { title: '', categoryId: '', imageFiles: [] } });
      return (
        <FormProvider {...form}>
          <MyProductPhotoSuggestions hint />
        </FormProvider>
      );
    }
    render(<First />);
    expect(
      screen.getByText(/Mit einem Foto schlagen wir dir Name und Kategorie vor/)
    ).toBeVisible();
    addPhoto();
    expect(screen.queryByText(/Mit einem Foto schlagen wir/)).toBeNull();
    expect(screen.getByText(/Foto wird erkannt/)).toBeVisible();
    await screen.findByRole('button', { name: /Kuscheltier/ });
  });

  it('shows nothing without a photo', () => {
    render(<Form />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('loads with the form, before there is a photo', async () => {
    render(<Form />);
    await vi.waitFor(() => expect(preload).toHaveBeenCalledOnce());
    expect(recognize).not.toHaveBeenCalled();
  });

  it('stays hidden when an admin switched it off', async () => {
    flags = { is_photo_suggestions_enabled: false };
    localStorage.setItem('bazarpro.photoSuggestions.used', '1');
    render(<Form />);
    addPhoto();
    await act(() => vi.dynamicImportSettled());
    expect(screen.queryByRole('button')).toBeNull();
    expect(recognize).not.toHaveBeenCalled();
    expect(preload).not.toHaveBeenCalled();
  });

  it('skips automatic recognition when the title and category are fixed', async () => {
    localStorage.setItem('bazarpro.photoSuggestions.used', '1');
    render(<Form fixed />);
    addPhoto();
    await act(() => vi.dynamicImportSettled());
    expect(screen.queryByRole('button')).toBeNull();
    expect(recognize).not.toHaveBeenCalled();
  });

  it('updates allowed categories without recognizing the same photo again', async () => {
    localStorage.setItem('bazarpro.photoSuggestions.used', '1');
    const { rerender } = render(<Form />);
    addPhoto();
    await screen.findByRole('button', { name: 'Kuscheltier (Puppen & Plüsch)' });
    rerender(<Form bazaars={[{ categories: ['toys'] }]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Kuscheltier (Spielzeug)' }));
    expect(form.getValues('categoryId')).toBe('toys');
    expect(recognize).toHaveBeenCalledTimes(1);
  });

  it('asks first who saves data', async () => {
    saveData(true);
    render(<Form />);
    addPhoto();
    await act(() => vi.dynamicImportSettled());
    expect(preload).not.toHaveBeenCalled();
    expect(recognize).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Artikel auf dem Foto erkennen' }));
    expect(await screen.findByRole('button', { name: /Kuscheltier/ })).toBeVisible();
  });

  it('fills in name and category with one tap and shows which one it was', async () => {
    render(<Form />);
    addPhoto();

    const teddy = await screen.findByRole('button', { name: 'Kuscheltier (Puppen & Plüsch)' });
    expect(screen.getByRole('button', { name: 'Puppe (Puppen & Plüsch)' })).toBeVisible();
    expect(recognize).toHaveBeenCalledWith(photo);

    fireEvent.click(teddy);
    expect(form.getValues()).toMatchObject({ title: 'Kuscheltier', categoryId: 'plush' });
    expect(teddy).toHaveAttribute('aria-pressed', 'true');
    // A more exact title is still the same thing, another category is not
    act(() => form.setValue('title', 'Kuscheltier Hase'));
    expect(teddy).toHaveAttribute('aria-pressed', 'true');
    act(() => form.setValue('categoryId', 'toys'));
    expect(teddy).toHaveAttribute('aria-pressed', 'false');
    act(() => form.setValue('title', 'Kuscheltier'));
    // Another suggestion replaces its own title
    fireEvent.click(screen.getByRole('button', { name: 'Puppe (Puppen & Plüsch)' }));
    expect(form.getValues('title')).toBe('Puppe');
  });

  it('keeps a title the seller typed', async () => {
    render(<Form title="Steiff-Teddy" />);
    addPhoto();
    fireEvent.click(await screen.findByRole('button', { name: /Kuscheltier/ }));
    expect(form.getValues()).toMatchObject({ title: 'Steiff-Teddy', categoryId: 'plush' });
  });

  it('recognises by itself once used before, also when saving data', async () => {
    saveData(true);
    localStorage.setItem('bazarpro.photoSuggestions.used', '1');
    render(<Form />);
    addPhoto();
    expect(await screen.findByRole('button', { name: /Kuscheltier/ })).toBeVisible();
  });

  it('takes the photos from outside the form, e.g. in the walk-in dialog', async () => {
    localStorage.setItem('bazarpro.photoSuggestions.used', '1');
    function Outside() {
      form = useForm<Values>({ defaultValues: { title: '', categoryId: '', imageFiles: [] } });
      return (
        <FormProvider {...form}>
          <MyProductPhotoSuggestions files={[photo]} />
        </FormProvider>
      );
    }
    render(<Outside />);
    fireEvent.click(await screen.findByRole('button', { name: 'Kuscheltier (Puppen & Plüsch)' }));
    expect(form.getValues('categoryId')).toBe('plush');
  });

  it('says so when it sees nothing it knows or fails', async () => {
    vi.mocked(recognize).mockResolvedValueOnce(probs({}));
    render(<Form />);
    addPhoto();
    expect(await screen.findByText(/nichts Bekanntes/)).toBeVisible();

    vi.mocked(recognize).mockRejectedValueOnce(new Error('offline'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    act(() => form.setValue('imageFiles', [photo, new File(['y'], 'b.jpg')]));
    // The newest photo counts
    expect(await screen.findByText(/hat nicht geklappt/)).toBeVisible();
  });
});
