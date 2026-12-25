import { describe, expect, it } from 'vitest';
import { publication } from './publication';

describe('publication', () => {
  it('follows the time, not a switch', () => {
    expect(publication({}, 10)).toBe('published');
    expect(publication({ heldBack: true }, 10)).toBe('held');
    expect(publication({ heldBack: true, publishAt: 11 }, 10)).toBe('planned');
    expect(publication({ heldBack: true, publishAt: 10 }, 10)).toBe('published');
  });
});
