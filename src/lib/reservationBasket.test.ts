import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { Id } from './api/types';
import { setBasket, toggleInBasket, useReservationBasket } from './reservationBasket';

const id = (value: string) => value as Id<'products'>;

it('keeps what a visitor chose, per bazaar', () => {
  const first = renderHook(() => useReservationBasket('one'));
  const other = renderHook(() => useReservationBasket('two'));
  act(() => toggleInBasket('one', id('a')));
  act(() => toggleInBasket('one', id('b')));
  act(() => toggleInBasket('one', id('a')));
  expect(first.result.current).toEqual(['b']);
  expect(other.result.current).toEqual([]);
  expect(localStorage.getItem('bazarpro.reservation.one')).toBe('["b"]');
  act(() => setBasket('one', []));
  expect(localStorage.getItem('bazarpro.reservation.one')).toBeNull();
});

it('reads what another tab chose, and survives broken storage', () => {
  const { result } = renderHook(() => useReservationBasket('tab'));
  const change = (value: string) => {
    localStorage.setItem('bazarpro.reservation.tab', value);
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'bazarpro.reservation.tab' }));
    });
  };
  change('["c", 5]');
  expect(result.current).toEqual(['c']);
  change('{');
  expect(result.current).toEqual([]);
});
