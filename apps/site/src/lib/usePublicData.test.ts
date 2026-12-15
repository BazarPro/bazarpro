// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@app/lib/api/functions';
import { publicQuery } from '@app/lib/api/publicApi';
import { usePublicData } from './usePublicData';

vi.mock('@app/lib/api/publicApi', () => ({ publicQuery: vi.fn() }));
const query = vi.mocked(publicQuery);

beforeEach(() => {
  vi.useFakeTimers();
  query.mockReset();
});
afterEach(() => vi.useRealTimers());

/** Lets the pending answers and effects settle */
const settle = () => act(async () => {});

describe('usePublicData', () => {
  it('loads once in the browser and hands over the answer', async () => {
    query.mockResolvedValue([{ _id: 'e1' }]);
    const { result } = renderHook(() => usePublicData(api.events.get, { includePast: false }));
    expect(result.current).toEqual({ data: undefined, failed: false });
    await settle();
    expect(result.current).toEqual({ data: [{ _id: 'e1' }], failed: false });
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][2]).toEqual({ includePast: false });
  });

  it('tries three times before it gives up', async () => {
    query.mockRejectedValue(new TypeError('Failed to fetch'));
    const { result } = renderHook(() => usePublicData(api.events.get, { includePast: false }));
    await settle();
    expect(result.current.failed).toBe(false);
    await act(async () => vi.advanceTimersByTimeAsync(2000));
    expect(result.current.failed).toBe(false);
    await act(async () => vi.advanceTimersByTimeAsync(2000));
    expect(result.current).toEqual({ data: undefined, failed: true });
    expect(query).toHaveBeenCalledTimes(3);
  });

  it('a second try can still bring the list', async () => {
    query.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue([]);
    const { result } = renderHook(() => usePublicData(api.events.get, { includePast: false }));
    await settle();
    await act(async () => vi.advanceTimersByTimeAsync(2000));
    expect(result.current).toEqual({ data: [], failed: false });
  });

  it('asks nothing while skipped', async () => {
    const { result } = renderHook(() => usePublicData(api.products.getImageUrls, 'skip'));
    await settle();
    expect(query).not.toHaveBeenCalled();
    expect(result.current).toEqual({ data: undefined, failed: false });
  });

  it('shows no answer to other arguments, and drops a request it no longer needs', async () => {
    let resolveFirst: (value: unknown) => void = () => {};
    query
      .mockImplementationOnce(() => new Promise((resolve) => (resolveFirst = resolve)))
      .mockResolvedValueOnce(['all']);
    const { result, rerender } = renderHook(
      ({ includePast }) => usePublicData(api.events.get, { includePast }),
      { initialProps: { includePast: false } }
    );
    await settle();
    const firstSignal = query.mock.calls[0][3] as AbortSignal;
    rerender({ includePast: true });
    expect(firstSignal.aborted).toBe(true);
    await settle();
    expect(result.current.data).toEqual(['all']);
    resolveFirst(['upcoming']);
    await settle();
    expect(result.current.data).toEqual(['all']);
  });
});
