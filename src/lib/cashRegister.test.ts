import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CashRegister, Id } from './api/types';
import { useMutation, useOptionalQuery } from './api/react';
import { chooseRegister, resetRegisterChoice, useCashRegister } from './cashRegister';

vi.mock('./api/react', () => ({ useMutation: vi.fn(), useOptionalQuery: vi.fn() }));
const offline = vi.hoisted(() => ({ now: false }));
vi.mock('./offlineMode', () => ({ useDisconnected: () => offline.now }));

const bazaar = 'basar' as Id<'events'>;
const register = (id: string, more: Partial<CashRegister> = {}) =>
  ({ _id: id, name: `Kasse ${id}`, ...more }) as CashRegister;
const mutation = vi.fn();
let registers: CashRegister[] | undefined;
const mount = () => renderHook(() => useCashRegister(bazaar)).result;

beforeEach(() => {
  localStorage.clear();
  resetRegisterChoice();
  offline.now = false;
  mutation.mockReset().mockResolvedValue(null);
  vi.mocked(useMutation).mockReturnValue(mutation as unknown as ReturnType<typeof useMutation>);
  vi.mocked(useOptionalQuery).mockImplementation(
    (() => registers) as unknown as typeof useOptionalQuery
  );
});

describe('the cash register of this device', () => {
  it('has nothing to choose with one register', () => {
    registers = [register('1')];
    chooseRegister(bazaar, '1' as Id<'cashRegisters'>);
    expect(mount().current).toMatchObject({ several: false, registerId: undefined });
  });

  it('is kept over a reload, until it is gone or handed over', async () => {
    registers = [register('1'), register('2')];
    const first = mount();
    expect(first.current).toMatchObject({ several: true, registerId: undefined });
    await act(() => first.current.take('2' as Id<'cashRegisters'>));
    expect(first.current.registerId).toBe('2');
    expect(mutation).toHaveBeenCalledWith({ eventId: bazaar, registerId: '2' });
    resetRegisterChoice();
    expect(mount().current.registerId).toBe('2');
    registers = [register('1'), register('3')];
    expect(mount().current.registerId).toBeUndefined();
    registers = [register('1'), register('2')];
    const again = mount();
    await act(() => again.current.leave('2' as Id<'cashRegisters'>));
    expect(again.current.registerId).toBeUndefined();
  });

  it('pays out from another register without moving the sales', () => {
    registers = [register('1'), register('2')];
    chooseRegister(bazaar, '1' as Id<'cashRegisters'>);
    const payout = () =>
      renderHook(() => useCashRegister(bazaar, { use: 'payout' })).result.current.registerId;
    expect(payout()).toBe('1');
    chooseRegister(bazaar, '2' as Id<'cashRegisters'>, 'payout');
    expect(payout()).toBe('2');
    expect(mount().current.registerId).toBe('1');
  });

  it('says when somebody else took it over since', () => {
    chooseRegister(bazaar, '1' as Id<'cashRegisters'>);
    const holder = { holder: 'Ben', mine: false };
    registers = [register('1', { ...holder, since: Date.now() - 60_000 }), register('2')];
    expect(mount().current.takenOver).toBeUndefined();
    registers = [register('1', { ...holder, since: Date.now() + 60_000 }), register('2')];
    expect(mount().current.takenOver).toBe('Ben');
    registers = [
      register('1', { ...holder, mine: true, since: Date.now() + 60_000 }),
      register('2'),
    ];
    expect(mount().current.takenOver).toBeUndefined();
  });

  it('is chosen on the device alone without a connection', async () => {
    offline.now = true;
    registers = [register('1'), register('2')];
    const result = mount();
    await act(() => result.current.take('1' as Id<'cashRegisters'>));
    expect(mutation).not.toHaveBeenCalled();
    expect(result.current.registerId).toBe('1');
  });
});
