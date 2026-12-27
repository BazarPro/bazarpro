/**
 * Text files only the pages of the team, the admins and signed-in sellers use, most of all
 * texts: loaded with those pages (src/i18n), as a chunk of their own (vite.config.ts). What a
 * visitor page needs belongs to another file (lib/visitorTexts.test.ts).
 */
export const TEAM_TEXTS = [
  'organizer',
  'admin',
  'onboarding',
  'dashboard',
  'seller',
  'sales',
  'leftovers',
  'volunteers',
] as const;
