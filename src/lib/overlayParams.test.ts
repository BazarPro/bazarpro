import { describe, expect, it } from 'vitest';
import { searchOfPage } from './overlayParams';

describe('searchOfPage', () => {
  it('is the same with and without the open details, so the page does not scroll up', () => {
    expect(searchOfPage('?seller=u1')).toBe(searchOfPage(''));
    expect(searchOfPage('?q=jacke&seller=u1')).toBe(searchOfPage('?q=jacke'));
  });

  it('leaves every other address as it is', () => {
    expect(searchOfPage('?q=a%20b')).toBe('?q=a%20b');
  });
});
