import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { useSellerParam } from './useSellerParam';

function Page() {
  const { sellerId, open, close } = useSellerParam();
  const { pathname, search } = useLocation();
  return (
    <>
      <output>{`${pathname}${search} ${sellerId}`}</output>
      <button onClick={() => open('v1')}>one</button>
      <button onClick={() => open('v2')}>two</button>
      <button onClick={close}>close</button>
    </>
  );
}
const show = (entries: string[]) =>
  render(
    <MemoryRouter initialEntries={entries}>
      <Page />
    </MemoryRouter>
  );
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const at = () => screen.getByRole('status').textContent;

describe('useSellerParam', () => {
  it('goes back to the list it was opened from, also after another seller', () => {
    show(['/before', '/sellers?q=x']);
    click('one');
    expect(at()).toBe('/sellers?q=x&seller=v1 v1');
    click('two');
    expect(at()).toBe('/sellers?q=x&seller=v2 v2');
    click('close');
    expect(at()).toBe('/sellers?q=x null');
  });

  it('stays on the page when a link opened it', () => {
    show(['/before', '/sellers?seller=v1']);
    click('close');
    expect(at()).toBe('/sellers null');
  });
});
