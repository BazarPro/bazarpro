import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Id } from '../../lib/api/types';
import { StorageImage } from './StorageImage';

vi.mock('../../lib/api/react', () => ({
  useApiClient: () => ({ fileUrl: (id: string) => `https://app.test/api/files/${id}` }),
}));

const id = (value: string) => value as Id<'_storage'>;

describe('StorageImage', () => {
  it('loads a copy as large as it is shown, once it comes near the screen', () => {
    const { rerender } = render(<StorageImage storageId={id('f1')} sizes="48px" alt="Laufrad" />);
    const image = screen.getByRole('img', { name: 'Laufrad' });
    expect(image).toHaveAttribute('loading', 'lazy');
    expect(image).toHaveAttribute('sizes', '48px');
    expect(image.getAttribute('srcset')).toContain('https://app.test/api/files/f1?w=160 160w');
    rerender(<StorageImage storageId={id('f1')} sizes="100vw" alt="Laufrad" loading="eager" />);
    expect(screen.getByRole('img')).toHaveAttribute('loading', 'eager');
  });

  it('shows the placeholder for a missing picture, and the next picture again', () => {
    const onError = vi.fn();
    const picture = (file: string) => (
      <StorageImage storageId={id(file)} sizes="48px" alt="Laufrad" onError={onError} />
    );
    const { rerender } = render(picture('gone'));
    fireEvent.error(screen.getByRole('img'));
    expect(onError).toHaveBeenCalledOnce();
    expect(screen.getByRole('img').getAttribute('src')).toMatch(/^data:image/);
    rerender(picture('f2'));
    expect(screen.getByRole('img')).toHaveAttribute('src', 'https://app.test/api/files/f2?w=800');
  });
});
