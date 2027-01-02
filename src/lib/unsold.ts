/** What becomes of an unsold item: the seller takes it, leaves it, or nobody finds it */
export type Outcome = 'back' | 'donated' | 'missing';

export type Unsold = {
  _id: string;
  title: string;
  price: number;
  /** The seller leaves it to the bazaar as a donation */
  donationReleased?: boolean;
  missing?: boolean;
};

export const firstOutcome = (item: Unsold): Outcome =>
  item.donationReleased ? 'donated' : item.missing ? 'missing' : 'back';
