import { CardPaymentScene } from '@app/pages/public/landing/components/demo/CardPaymentScene';
import { NAMESPACES as PAYMENT } from './PaymentDemo';
import { createElement, type ComponentType } from 'react';
import type { Doc, Id } from '@app/lib/api/types';
import { ContactContent } from '@app/pages/public/company/ContactContent';
import { SortingGame } from '@app/pages/public/company/components/SortingGame';
import { LandingEventsSection } from '@app/pages/public/landing/components/LandingEventsSection';
import { LandingFeatures } from '@app/pages/public/landing/components/LandingFeatures';
import { MarketDemo } from '@app/pages/public/landing/components/MarketDemo';
import type { Namespace } from '../lib/islandI18n';
import { NAMESPACES as CONTACT } from './Contact';
import { siteCardParts } from '../lib/siteCardParts';
import { NAMESPACES as EVENTS } from './LandingEvents';
import { NAMESPACES as FEATURES } from './LandingFeatures';
import { NAMESPACES as PROCESS } from './MarketDemo';
import { NAMESPACES as GAME } from './SortingGame';

/** For tests: a fixed day, so two renders show the same dates */
export const NOW = new Date('2027-03-01T10:00:00Z').getTime();
const DAY = 24 * 60 * 60 * 1000;

const CATEGORY = {
  _id: 'c1' as Id<'categories'>,
  _creationTime: NOW,
  label: 'Kinderkleidung',
  translations: { en: "Children's clothing" },
} as Doc<'categories'>;

/** A bazaar with all a card names: kinds, fees, places, registration until, region */
const EVENT = {
  _id: 'e1' as Id<'events'>,
  _creationTime: NOW,
  title: 'Frühjahrsbasar',
  startDate: NOW + 12 * DAY,
  endDate: NOW + 12 * DAY + 5 * 60 * 60 * 1000,
  city: 'Ulm',
  postalCode: '89073',
  location: 'Gemeindehaus',
  coverImage: 'f1' as Id<'_storage'>,
  categories: [CATEGORY._id],
  commission: 15,
  vendorLimit: 80,
  sellerCount: 12,
  features: {
    allowedPostalCodes: { DE: ['89'] },
    intakeFee: 2,
    directSale: true,
    registrationEndsAt: NOW + 5 * DAY,
  },
} as unknown as Doc<'events'>;

const app = (path: string) => `https://app.test${path}`;

/**
 * The islands with what they show, rendered on the server for the tests: an island loads
 * only the namespaces it names, and those must be enough.
 */
export const ISLANDS: [string, ComponentType, readonly Namespace[]][] = [
  ['MarketDemo', MarketDemo, PROCESS],
  ['PaymentDemo', CardPaymentScene, PAYMENT],
  // Called, not created: its optional props object trips the types of createElement
  ['LandingFeatures', () => LandingFeatures({ compact: true }), FEATURES],
  ['LandingFeatures (full)', LandingFeatures, FEATURES],
  ['SortingGame', SortingGame, GAME],
  [
    'LandingEvents',
    () =>
      createElement(LandingEventsSection, {
        events: [EVENT],
        categories: [CATEGORY],
        includePast: false,
        onIncludePastChange: () => {},
        card: siteCardParts(app, { f1: 'https://app.test/api/files/f1' }),
      }),
    EVENTS,
  ],
  [
    'LandingEvents (none)',
    () =>
      createElement(LandingEventsSection, {
        events: [],
        categories: [],
        includePast: true,
        onIncludePastChange: () => {},
        card: siteCardParts(app, {}),
      }),
    EVENTS,
  ],
  [
    'LandingEvents (failed)',
    () =>
      createElement(LandingEventsSection, {
        events: undefined,
        categories: undefined,
        includePast: false,
        onIncludePastChange: () => {},
        card: siteCardParts(app, {}),
        failed: true,
      }),
    EVENTS,
  ],
  ['Contact', () => createElement(ContactContent, { send: async () => {} }), CONTACT],
];
