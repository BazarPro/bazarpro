import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FallbackImage } from './fallback-image';

describe('FallbackImage without a picture', () => {
  it('keeps the text of its place instead of an English one (#495)', () => {
    const { rerender } = render(<FallbackImage alt="Laufrad" />);
    expect(screen.getByRole('img', { name: 'Laufrad' })).toBeInTheDocument();
    // Decoration stays silent
    rerender(<FallbackImage alt="" />);
    expect(screen.queryByRole('img')).toBeNull();
  });
});
