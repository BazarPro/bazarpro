import type { ProofSettings } from '../../../../../shared/eventFeatures';
export type Line = { productId: string; title: string; price: number; categoryId?: string };
export type Choices = Record<string, { selected: boolean; coding?: string } | undefined>;

export function selectProofs(policy: ProofSettings | undefined, lines: Line[], choices: Choices) {
  if (!policy || policy.mode === 'off') return [];
  return lines.flatMap(({ productId, price, categoryId }) => {
    const choice = choices[productId];
    const suggested =
      policy.mode === 'suggest' &&
      ((policy.minimum != null && price >= policy.minimum) ||
        policy.categories.includes(categoryId ?? ''));
    return policy.mode === 'all' || (choice?.selected ?? suggested)
      ? [{ productId, coding: choice?.coding?.trim() || undefined }]
      : [];
  });
}
