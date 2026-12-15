import { describe, expect, it } from 'vitest';
import { helveticaWidth } from './labelFontMetrics';

/** Widths a browser measures (canvas, Helvetica/Arial at 1000 px), see labelFontMetrics.ts */
describe('helveticaWidth', () => {
  it('measures like the browser', () => {
    expect(helveticaWidth('14,50')).toBeCloseTo(2.502, 3);
    expect(helveticaWidth('Matschhose')).toBeCloseTo(5.392, 2);
    expect(helveticaWidth('Größe 98')).toBeCloseTo(4.224, 3);
  });

  it('knows bold, the euro sign and other characters', () => {
    expect(helveticaWidth('98', true)).toBe(1.112);
    expect(helveticaWidth('r', true)).toBeGreaterThan(helveticaWidth('r'));
    expect(helveticaWidth('€')).toBe(0.556);
    // Not in the table: as wide as a digit
    expect(helveticaWidth('漢')).toBe(0.556);
  });
});
