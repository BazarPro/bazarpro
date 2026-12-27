/** The two halves of the page of a bazaar one takes part in */
export const BAZAAR_VIEWS = ['messages', 'settings'] as const;
export type BazaarView = (typeof BAZAAR_VIEWS)[number];

/** The own settings at a bazaar, by the hash that leads to them, also in mails */
export const BAZAAR_SETTINGS = {
  payout: '#auszahlung',
  slots: '#zeitfenster',
  leftovers: '#unverkauft',
  helping: '#mithelfen',
} as const;
export type BazaarSetting = keyof typeof BAZAAR_SETTINGS;

/** Where a seller or helper reads the messages of a bazaar and settles their own things. */
export const myBazaarPath = (eventId: string, setting?: BazaarSetting) =>
  `/my-bazaars/${eventId}${setting ? BAZAAR_SETTINGS[setting] : ''}`;

/** Whether a hash belongs to one of the settings */
export const settingOfHash = (hash: string): BazaarSetting | undefined =>
  (Object.keys(BAZAAR_SETTINGS) as BazaarSetting[]).find((key) => BAZAAR_SETTINGS[key] === hash);
