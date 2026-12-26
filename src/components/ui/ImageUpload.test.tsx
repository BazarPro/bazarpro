import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ImageUpload } from './ImageUpload';

it('changes nothing when only files of the wrong kind are dropped (#495)', async () => {
  const onFilesChange = vi.fn();
  const { container } = render(<ImageUpload onFilesChange={onFilesChange} maxFiles={1} />);
  fireEvent.change(container.querySelector('input[type="file"]')!, {
    target: { files: [new File(['a;b'], 'liste.csv', { type: 'text/csv' })] },
  });
  expect(await screen.findByText(/Einige Dateien|nicht/)).toBeInTheDocument();
  // An empty choice would take the template chosen before away
  expect(onFilesChange).not.toHaveBeenCalled();
});
