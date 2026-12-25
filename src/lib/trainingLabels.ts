import type { Id } from './api/types';
import type { LabelText } from './labelLayout';

/**
 * The two items of a training run at the cash desk (#442). They exist nowhere but here: no
 * database, no copy on the device. Their ids have the length and the dashes of a real one, so
 * the printed code is just as dense and tests the scanner as a real label does, but they are
 * no UUIDs: `productIdFromCode` and the backend refuse them.
 */
export const TRAINING_ITEMS = [
  {
    id: 'uebung00-0000-0000-0000-000000000001' as Id<'products'>,
    /** Typed instead of scanned */
    code: 'TEST1',
    title: 'jacket',
    size: '104',
    price: 8,
  },
  {
    id: 'uebung00-0000-0000-0000-000000000002' as Id<'products'>,
    code: 'TEST2',
    title: 'book',
    size: undefined,
    price: 3.5,
  },
] as const;

export type TrainingItem = (typeof TRAINING_ITEMS)[number];

const LABEL_URL = /\/p\/(uebung00-[0-9a-z-]{27})(?![0-9a-z-])/i;

/** The training item of a scanned label, its id or its typed code; null for anything else. */
export function trainingItemOf(code: string): TrainingItem | null {
  const value = code.trim();
  const id = (value.match(LABEL_URL)?.[1] ?? value).toLowerCase();
  return TRAINING_ITEMS.find((item) => item.id === id || item.code.toLowerCase() === id) ?? null;
}

/** What is printed on a training label; the name says it is one, whoever finds it later. */
export function trainingLabel(
  item: TrainingItem,
  title: string
): LabelText & { productId: Id<'products'> } {
  return { productId: item.id, title, size: item.size, price: item.price };
}
