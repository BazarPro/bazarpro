import { describe, expect, it } from 'vitest';
import { helveticaWidth } from './labelFontMetrics';
import { MM_PER_PT, planLabel, type LabelText, type MeasureText } from './labelLayout';

const measure: MeasureText = (text, pt, bold) => helveticaWidth(text, bold) * pt * MM_PER_PT;

const label: LabelText = {
  title: 'Winterjacke mit abnehmbarer Kapuze und Handschuhen',
  sortCode: 1234,
  size: '104/110',
  price: 1200,
};

describe('the heart of a donation on a label (#423)', () => {
  it.each(['standard', 'small'] as const)('touches nothing else on a %s label', (format) => {
    const plan = planLabel({ ...label, donation: true }, format, measure);
    const heart = plan.heart!;
    const box = {
      left: heart.x,
      right: heart.x + heart.size,
      top: heart.y,
      bottom: heart.y + heart.size,
    };
    expect(box.right).toBeLessThanOrEqual(plan.width - 1);
    const apart = (left: number, right: number, top: number, bottom: number) =>
      right <= box.left || left >= box.right || bottom <= box.top || top >= box.bottom;
    const { qr, mark } = plan;
    expect(apart(qr.x, qr.x + qr.size, qr.y, qr.y + qr.size)).toBe(true);
    expect(apart(mark!.x, mark!.x + mark!.width, mark!.y, mark!.y + mark!.height)).toBe(true);
    for (const text of plan.texts) {
      const width = measure(text.text, text.pt, text.bold);
      const left =
        text.align === 'left'
          ? text.x
          : text.align === 'right'
            ? text.x - width
            : text.x - width / 2;
      const top = text.y - text.pt * MM_PER_PT * 0.72;
      expect(apart(left, left + width, top, text.y), text.text).toBe(true);
    }
  });

  it('leaves other labels as they were', () => {
    for (const format of ['standard', 'small'] as const) {
      expect(planLabel(label, format, measure).heart).toBeUndefined();
    }
    // Only the title gives way
    const texts = (donation: boolean) =>
      planLabel({ ...label, donation }, 'standard', measure).texts;
    expect(texts(true)).toEqual(texts(false));
  });
});
