import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PhotoViewerOptions } from '../../../../lib/photoViewer';
import { PublicProductImageGallery } from './PublicProductImageGallery';

const viewer = vi.hoisted(() => ({ open: vi.fn(), close: vi.fn() }));
vi.mock('../../../../lib/photoViewer', () => ({ openPhotoViewer: viewer.open }));

const images = ['/api/files/a', '/api/files/b', '/api/files/c'];
const openButton = () => screen.getByRole('button', { name: 'Bild groß anzeigen' });
const options = () => viewer.open.mock.lastCall![0] as PhotoViewerOptions;

describe('PublicProductImageGallery', () => {
  beforeEach(() => {
    viewer.open.mockReset().mockResolvedValue(viewer.close);
    viewer.close.mockReset();
  });

  it('opens the photo shown and goes on with the one swiped to', async () => {
    render(<PublicProductImageGallery images={images} productTitle="Laufrad" />);
    fireEvent.click(screen.getByRole('button', { name: 'Nächstes Bild' }));
    expect(viewer.open).not.toHaveBeenCalled();
    fireEvent.click(openButton());
    // An impatient second tap opens no second viewer
    fireEvent.click(openButton());
    await waitFor(() => expect(viewer.open).toHaveBeenCalledOnce());
    expect(options()).toMatchObject({ images, index: 1, title: 'Laufrad' });

    act(() => options().onClose(2));
    expect(screen.getByText('3 / 3')).toBeInTheDocument();
    fireEvent.click(openButton());
    await waitFor(() => expect(viewer.open).toHaveBeenCalledTimes(2));
    expect(options().index).toBe(2);
  });

  it('takes the photo away with its page', async () => {
    const { unmount } = render(<PublicProductImageGallery images={images} productTitle="Rad" />);
    fireEvent.click(openButton());
    await waitFor(() => expect(viewer.open).toHaveBeenCalled());
    unmount();
    await waitFor(() => expect(viewer.close).toHaveBeenCalledOnce());
  });

  it('tries again after its code did not load', async () => {
    viewer.open.mockRejectedValueOnce(new Error('offline'));
    render(<PublicProductImageGallery images={images} productTitle="Rad" />);
    fireEvent.click(openButton());
    await waitFor(() => expect(viewer.open).toHaveBeenCalledOnce());
    await act(async () => {});
    fireEvent.click(openButton());
    await waitFor(() => expect(viewer.open).toHaveBeenCalledTimes(2));
  });
});
