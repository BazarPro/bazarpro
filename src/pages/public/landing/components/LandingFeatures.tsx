import {
  ArrowRight,
  BadgePercent,
  Calculator,
  Calendar,
  CalendarPlus,
  Camera,
  ClipboardCheck,
  CreditCard,
  HandCoins,
  Handshake,
  IdCard,
  KeyRound,
  Layers,
  Map as MapIcon,
  Megaphone,
  MessageCircleQuestionMark,
  MessagesSquare,
  PackageCheck,
  Printer,
  Radio,
  Receipt,
  ScanLine,
  Search,
  SlidersHorizontal,
  Smartphone,
  Tag,
  UserPlus,
  Users,
  Wallet,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { cn } from '../../../../lib/utils';
import { docsUrl } from '../../../../lib/links';
import { Trans, useTranslation } from 'react-i18next';
import { MarketingLink } from '../../../../components/marketing/MarketingLink';
import { useMarketing } from '../../../../components/marketing/marketingEnv';
import { LandingProcess } from './LandingProcess';
import '../landing.css';
import { BikeWithTag, HangTag } from './demo/Illustrations';
import { FeatureHighlights } from './demo/FeatureHighlights';

interface Feature {
  icon: LucideIcon;
  /** Texts: landing.features.<group>.items.<id> */
  id: string;
}

interface FeatureGroup {
  icon: LucideIcon;
  id: 'seller' | 'organizer' | 'visitor';
  accent: string;
  iconBox: string;
  features: Feature[];
}

const groups: FeatureGroup[] = [
  {
    icon: Calendar,
    id: 'organizer',
    // The groups in one colour: yellow and green have their own meaning in the app
    accent: 'text-primary',
    iconBox: 'bg-primary/15 text-primary',
    features: [
      { icon: CalendarPlus, id: 'calendarPlus' },
      { icon: SlidersHorizontal, id: 'slidersHorizontal' },
      { icon: KeyRound, id: 'keyRound' },
      { icon: MapIcon, id: 'mapIcon' },
      { icon: Users, id: 'users' },
      { icon: PackageCheck, id: 'packageCheck' },
      { icon: Smartphone, id: 'smartphone' },
      { icon: CreditCard, id: 'creditCard' },
      { icon: WifiOff, id: 'wifiOff' },
      { icon: UserPlus, id: 'userPlus' },
      { icon: Wallet, id: 'wallet' },
      { icon: Megaphone, id: 'megaphone' },
    ],
  },
  {
    icon: Tag,
    id: 'seller',
    accent: 'text-primary',
    iconBox: 'bg-primary/15 text-primary',
    features: [
      { icon: Camera, id: 'camera' },
      { icon: Layers, id: 'layers' },
      { icon: Printer, id: 'printer' },
      { icon: BadgePercent, id: 'badgePercent' },
      { icon: Handshake, id: 'handshake' },
      { icon: MessagesSquare, id: 'messagesSquare' },
      { icon: Radio, id: 'radio' },
      { icon: IdCard, id: 'idCard' },
      { icon: Calculator, id: 'calculator' },
    ],
  },
  {
    icon: Search,
    id: 'visitor',
    accent: 'text-primary',
    iconBox: 'bg-primary/15 text-primary',
    features: [
      { icon: Search, id: 'search' },
      { icon: ClipboardCheck, id: 'clipboardCheck' },
      { icon: ScanLine, id: 'scanLine' },
      { icon: HandCoins, id: 'handCoins' },
      { icon: MessageCircleQuestionMark, id: 'messageCircleQuestionMark' },
      { icon: Receipt, id: 'receipt' },
    ],
  },
];

// The interactive examples and the two detailed guides already explain these.
const demonstrated = new Set([
  'calendarPlus',
  'creditCard',
  'wifiOff',
  'badgePercent',
  'handshake',
  'handCoins',
]);

export function LandingFeatures({ compact = false }: { compact?: boolean } = {}) {
  const { t, i18n } = useTranslation('landing');
  const { page } = useMarketing();
  const [activeGroup, setActiveGroup] = useState(0);

  return (
    <>
      {!compact && <FeatureHighlights />}
      <section className={cn('py-14 sm:py-20', !compact && 'my-14 bg-muted/30 sm:my-20')}>
        <div className="container mx-auto px-4">
          <div className="mx-auto mb-6 max-w-2xl space-y-3 text-center">
            <h2 className="text-balance text-3xl font-bold tracking-tight sm:text-4xl md:text-5xl">
              {t(compact ? 'features.overview' : 'features.title')}
            </h2>
            {!compact && (
              <p className="text-pretty text-lg text-muted-foreground">{t('features.subtitle')}</p>
            )}
          </div>

          <div
            role="tablist"
            aria-label={t('features.tablist')}
            className="mx-auto mb-6 flex max-w-md rounded-2xl border bg-background p-1.5 shadow-sm"
          >
            {groups.map((group, index) => (
              <button
                key={group.id}
                type="button"
                role="tab"
                id={`features-tab-${index}`}
                aria-selected={index === activeGroup}
                tabIndex={index === activeGroup ? 0 : -1}
                onKeyDown={(event) => {
                  const next = {
                    ArrowRight: (index + 1) % groups.length,
                    ArrowLeft: (index + groups.length - 1) % groups.length,
                    Home: 0,
                    End: groups.length - 1,
                  }[event.key];
                  if (next === undefined) return;
                  event.preventDefault();
                  setActiveGroup(next);
                  document.getElementById(`features-tab-${next}`)?.focus();
                }}
                aria-controls={`features-panel-${index}`}
                onClick={() => setActiveGroup(index)}
                className={cn(
                  'flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl px-1.5 py-2 text-[0.8125rem] font-semibold transition-colors sm:px-2 sm:text-sm',
                  index === activeGroup
                    ? cn('shadow-sm', group.iconBox)
                    : 'text-muted-foreground hover:bg-muted'
                )}
              >
                <group.icon className="hidden h-4 w-4 shrink-0 min-[400px]:block" />
                <span className="truncate">{t(`features.groups.${group.id}.short`)}</span>
              </button>
            ))}
          </div>

          <div className="mx-auto max-w-6xl">
            {groups.map((group, index) => (
              <div
                key={group.id}
                role="tabpanel"
                id={`features-panel-${index}`}
                aria-labelledby={`features-tab-${index}`}
                hidden={index !== activeGroup}
                className={
                  compact
                    ? undefined
                    : 'landing-fade-up rounded-[2rem] border bg-card p-6 shadow-sm sm:p-7'
                }
              >
                {compact ? (
                  index === activeGroup && <RoleExample role={group.id} />
                ) : (
                  <>
                    <h3
                      className={cn('mb-5 flex items-center gap-2 text-lg font-bold', group.accent)}
                    >
                      <group.icon className="h-5 w-5" />
                      {t(`features.groups.${group.id}.title`)}
                    </h3>
                    <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                      {group.features
                        .filter((feature) => !demonstrated.has(feature.id))
                        .map((feature) => (
                          <li key={feature.id} className="flex gap-3">
                            <span
                              className={cn(
                                'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
                                group.iconBox
                              )}
                            >
                              <feature.icon className="h-4 w-4" />
                            </span>
                            <div>
                              <p className="font-semibold leading-snug">
                                {t(
                                  `features.groups.${group.id}.items.${feature.id}.title` as never
                                )}
                              </p>
                              <p className="text-sm text-muted-foreground">
                                {t(`features.groups.${group.id}.items.${feature.id}.text` as never)}
                              </p>
                            </div>
                          </li>
                        ))}
                    </ul>
                  </>
                )}
              </div>
            ))}
          </div>

          {!compact && (
            <>
              {' '}
              <LandingProcess />
              <p className="mt-10 text-center text-muted-foreground">
                <Trans
                  i18nKey="features.docs"
                  ns="landing"
                  components={{
                    docs: (
                      <a
                        href={docsUrl(i18n.resolvedLanguage)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-primary underline-offset-4 hover:underline"
                      />
                    ),
                  }}
                />
              </p>
              <p className="mt-3 text-center text-muted-foreground">
                <Trans
                  // On /features itself only the way to the prices
                  i18nKey="features.morePricing"
                  ns="landing"
                  components={{
                    pricing: (
                      <MarketingLink
                        to={page('/pricing')}
                        className="font-semibold text-primary underline-offset-4 hover:underline"
                      />
                    ),
                  }}
                />
              </p>
            </>
          )}
        </div>
      </section>
    </>
  );
}

function RoleExample({ role }: { role: FeatureGroup['id'] }) {
  const { t } = useTranslation('landing');
  const { page } = useMarketing();
  const StatusIcon = { organizer: ScanLine, seller: Tag, visitor: MessagesSquare }[role];
  return (
    <div className="landing-fade-up mx-auto grid max-w-4xl items-center gap-6 pt-3 md:grid-cols-2 md:gap-12 md:pt-6">
      <div aria-hidden="true" className="relative mx-auto w-full max-w-[17rem] sm:max-w-[22rem]">
        <div className="absolute inset-x-4 inset-y-0 -rotate-6 rounded-[50%] bg-primary/10" />
        <BikeWithTag
          className="mx-auto w-[90%] pt-5"
          tag={
            <HangTag
              title={t('demo.bike')}
              price={45}
              className="w-14 -rotate-6 sm:w-[4.5rem]"
              overlay={
                role === 'organizer' && (
                  <span className="landing-scan-loop absolute inset-x-0 top-0 h-0.5 bg-tag shadow-[0_0_6px_var(--tag)] [--landing-scan-distance:2.2rem] sm:[--landing-scan-distance:2.8rem]" />
                )
              }
            />
          }
        />
        <span className="absolute right-0 top-0 flex rotate-3 items-center gap-2 rounded-2xl rounded-bl-sm bg-tag px-4 py-2 text-sm font-bold text-slate-950 shadow-md">
          <StatusIcon className="size-4" />
          {t(`features.example.${role}.status`)}
        </span>
      </div>
      <div className="mx-auto max-w-md text-center md:text-left">
        <h3 className="text-balance text-2xl font-bold tracking-tight sm:text-3xl">
          {t(`features.example.${role}.title`)}
        </h3>
        <p className="mt-3 text-pretty leading-relaxed text-muted-foreground sm:text-lg">
          {t(`features.example.${role}.text`)}
        </p>
        <MarketingLink
          to={page('/features')}
          className="group mt-4 inline-flex min-h-11 items-center gap-2 font-semibold text-primary"
        >
          {t('features.more')}
          <ArrowRight className="size-5 motion-safe:transition-transform motion-safe:group-hover:translate-x-1" />
        </MarketingLink>
      </div>
    </div>
  );
}
