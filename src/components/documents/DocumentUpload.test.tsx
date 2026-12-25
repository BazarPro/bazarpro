import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentView, Id } from '../../lib/api/types';
import { draftsOf, type DraftDocument } from '../../lib/documents';
import { DocumentList } from './DocumentList';
import { DocumentUpload } from './DocumentUpload';

const { uploadDocument, discardUploads } = vi.hoisted(() => ({
  uploadDocument: vi.fn(),
  discardUploads: vi.fn(),
}));
vi.mock('../../lib/api/react', () => ({
  useApiClient: () => ({
    uploadDocument,
    documentUrl: (id: string) => `https://api.example/api/documents/${id}`,
  }),
  useMutation: () => discardUploads,
}));
vi.mock('../../lib/imageProcessing', () => ({
  normalizeImageForUpload: async (file: File) => {
    if (file.name.startsWith('broken')) throw new Error('Could not load the image.');
    return file;
  },
}));

const SAVED: DocumentView[] = [
  { _id: 'd1' as Id<'documents'>, title: 'Flyer', contentType: 'application/pdf', size: 2048 },
  { _id: 'd2' as Id<'documents'>, title: 'Lageplan', contentType: 'image/webp', size: 4096 },
];
const pdf = (name: string) => new File(['%PDF-1.7'], name, { type: 'application/pdf' });

let current: DraftDocument[];
function Form({ initial = [], max = 5 }: { initial?: DraftDocument[]; max?: number }) {
  const [value, setValue] = useState(initial);
  current = value;
  return <DocumentUpload value={value} onChange={setValue} max={max} sortable />;
}

const choose = (...files: File[]) =>
  fireEvent.change(screen.getByLabelText('Dateien auswählen', { selector: 'input' }), {
    target: { files },
  });
const titles = () => screen.queryAllByRole<HTMLInputElement>('textbox').map((title) => title.value);

describe('DocumentUpload', () => {
  beforeEach(() => {
    let count = 0;
    uploadDocument.mockReset().mockImplementation(async (file: File) => ({
      fileId: `f${++count}`,
      contentType: file.type,
      size: file.size,
    }));
    discardUploads.mockReset().mockResolvedValue(null);
  });

  it('uploads PDFs and pictures at once, with a title from the file name', async () => {
    render(<Form />);
    choose(pdf('Regeln_2027.pdf'), new File(['x'], 'plan.png', { type: 'image/png' }));
    await waitFor(() => expect(current.map((draft) => draft.fileId)).toEqual(['f1', 'f2']));
    expect(titles()).toEqual(['Regeln 2027', 'plan']);
    expect(current.every((draft) => !draft.uploading)).toBe(true);
    expect(screen.getByRole('status')).toHaveTextContent('„plan.png“ ist hochgeladen.');
  });

  it('says which file was refused and why, and keeps the others', async () => {
    uploadDocument.mockRejectedValueOnce(new Error('Kein PDF'));
    render(<Form />);
    choose(
      pdf('fake.pdf'),
      new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' }),
      new File(['x'], 'broken.jpg', { type: 'image/jpeg' }),
      pdf('gut.pdf')
    );
    await waitFor(() => expect(current.map((draft) => draft.fileId)).toEqual(['f1']));
    expect(titles()).toEqual(['gut']);
    const errors = screen.getByRole('alert');
    expect(errors).toHaveTextContent('„fake.pdf“:');
    expect(errors).toHaveTextContent('„logo.svg“: Erlaubt sind nur Bilder');
    expect(errors).toHaveTextContent('„broken.jpg“: Das Bild lässt sich nicht lesen.');
    // Neither the type nor a broken picture needs the server
    expect(uploadDocument).toHaveBeenCalledTimes(2);
  });

  it('takes no more files than allowed', async () => {
    render(<Form max={2} initial={draftsOf(SAVED).slice(0, 1)} />);
    choose(pdf('a.pdf'), pdf('b.pdf'));
    await waitFor(() => expect(titles()).toEqual(['Flyer', 'a']));
    await waitFor(() => expect(current[1].fileId).toBe('f1'));
    expect(screen.getByRole('alert')).toHaveTextContent('höchstens 2 Dateien');
    expect(uploadDocument).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Weitere Dateien' })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
  });

  it('refuses a file over the limit before uploading it', async () => {
    render(<Form />);
    const large = pdf('large.pdf');
    Object.defineProperty(large, 'size', { value: 10 * 1024 * 1024 + 1 });
    choose(large);
    expect(await screen.findByText(/large.pdf“: Die Datei ist zu groß/)).toBeInTheDocument();
    expect(uploadDocument).not.toHaveBeenCalled();
    expect(titles()).toEqual([]);
  });

  it('sorts by buttons and keeps the focus on them', () => {
    render(<Form initial={draftsOf(SAVED)} />);
    expect(screen.getByRole('button', { name: '„Flyer“ nach oben' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '„Flyer“ nach unten' }));
    expect(titles()).toEqual(['Lageplan', 'Flyer']);
    // Last now: its other button takes the focus
    expect(screen.getByRole('button', { name: '„Flyer“ nach oben' })).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent('„Flyer“ steht jetzt an Stelle 2 von 2.');
  });

  it('replaces a file and keeps its title and place', async () => {
    render(<Form initial={draftsOf(SAVED)} />);
    fireEvent.click(
      screen.getByRole('button', { name: '„Flyer“ durch eine andere Datei ersetzen' })
    );
    fireEvent.change(screen.getByTestId('replace-document'), { target: { files: [pdf('n.pdf')] } });
    await waitFor(() => expect(current[0].fileId).toBe('f1'));
    expect(titles()).toEqual(['Flyer', 'Lageplan']);
    // The saved file goes when the form is saved, not before
    expect(discardUploads).not.toHaveBeenCalled();

    fireEvent.change(screen.getByTestId('replace-document'), { target: { files: [pdf('m.pdf')] } });
    await waitFor(() => expect(current[0].fileId).toBe('f2'));
    expect(discardUploads).toHaveBeenCalledWith({ fileIds: ['f1'] });
  });

  it('keeps the file when its replacement is refused', async () => {
    uploadDocument.mockRejectedValueOnce(new Error('Kein PDF'));
    render(<Form initial={draftsOf(SAVED)} />);
    fireEvent.click(
      screen.getByRole('button', { name: '„Flyer“ durch eine andere Datei ersetzen' })
    );
    fireEvent.change(screen.getByTestId('replace-document'), { target: { files: [pdf('n.pdf')] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('„n.pdf“:');
    expect(current[0]).toMatchObject({ documentId: 'd1', uploading: false });
    expect(current[0].fileId).toBeUndefined();
  });

  it('discards an upload that is removed, also while it is on its way', async () => {
    let arrive: (uploaded: unknown) => void = () => {};
    uploadDocument.mockReturnValueOnce(new Promise((resolve) => (arrive = resolve)));
    render(<Form />);
    choose(pdf('a.pdf'));
    fireEvent.click(await screen.findByRole('button', { name: '„a“ entfernen' }));
    expect(titles()).toEqual([]);
    expect(screen.getByRole('button', { name: 'Dateien auswählen' })).toHaveFocus();
    await act(async () => arrive({ fileId: 'late', contentType: 'application/pdf', size: 8 }));
    await waitFor(() => expect(discardUploads).toHaveBeenCalledWith({ fileIds: ['late'] }));
    expect(titles()).toEqual([]);
  });

  it('asks for a title', () => {
    render(<Form initial={draftsOf(SAVED).slice(0, 1)} />);
    const title = screen.getByLabelText('Titel der Datei 1');
    fireEvent.change(title, { target: { value: '' } });
    expect(title).toHaveAccessibleDescription('Bitte gib der Datei einen Titel.');
  });
});

describe('DocumentList', () => {
  it('names type and size; PDFs are saved, pictures open in a new tab', () => {
    render(<DocumentList documents={SAVED} />);
    const [flyer, map] = screen.getAllByRole('link');
    expect(flyer).toHaveAttribute('href', 'https://api.example/api/documents/d1');
    expect(flyer).toHaveAttribute('download');
    expect(flyer).toHaveTextContent('PDF · 2 kB');
    expect(map).not.toHaveAttribute('download');
    expect(map).toHaveAttribute('target', '_blank');
    expect(within(map).getByText('Öffnen')).toBeInTheDocument();
  });
});
