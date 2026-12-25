import type { SourceSeller } from '../../lib/api/types';

/** Nobody is taken over twice, nor against an exclusion */
export const canCome = (person: SourceSeller) =>
  person.conflict !== 'known' && person.conflict !== 'excluded';
