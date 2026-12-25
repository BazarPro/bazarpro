import { describe, expect, it } from 'vitest';
import { productIdFromCode } from './checkout';
import { labelQr, labelUrl } from './qrCode';
import { TRAINING_ITEMS, trainingItemOf } from './trainingLabels';

const REAL = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';

describe('training labels', () => {
  it.each(TRAINING_ITEMS.map((item) => [item.code, item] as const))(
    '%s is read from its label, its id and its typed code',
    (_, item) => {
      expect(trainingItemOf(labelUrl(item.id))).toBe(item);
      expect(trainingItemOf(` ${item.id} `)).toBe(item);
      expect(trainingItemOf(item.code.toLowerCase())).toBe(item);
    }
  );

  it.each(TRAINING_ITEMS.map((item) => [item.code, item] as const))(
    '%s is no item for the real cash desk',
    (_, item) => {
      for (const code of [labelUrl(item.id), item.id, item.code]) {
        expect(productIdFromCode(code)).toBeNull();
      }
    }
  );

  it('has codes as dense as those of real labels', () => {
    const size = (id: string) => labelQr(labelUrl(id), 30).code.modules.size;
    for (const item of TRAINING_ITEMS) expect(size(item.id)).toBe(size(REAL));
  });

  it('takes no real label and no other text for a training item', () => {
    for (const code of [labelUrl(REAL), REAL, '', 'TEST', 'TEST3', 'https://example.org']) {
      expect(trainingItemOf(code)).toBeNull();
    }
  });
});
