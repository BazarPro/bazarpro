import {
  CircleUser,
  HeartHandshake,
  Lock,
  LogOut,
  ShieldCheck,
  Store,
  Tag,
  UserPlus,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { api } from '../../lib/api/functions';
import { useQuery } from '../../lib/api/react';
import { cn } from '../../lib/utils';
import { SearchInput } from '../ui/search-input';
import type { RunDemoAction } from './DemoToolsPanel';
import type { DemoOverview } from './demoPhases';
import { useDemoAccount } from './useDemoAccount';

type Account = DemoOverview['accounts'][number];

const ROLES = [
  ['admin', ShieldCheck],
  ['organizer', Store],
  ['helper', HeartHandshake],
  ['seller', Tag],
  ['none', UserPlus],
] as const satisfies readonly (readonly [Account['role'], LucideIcon])[];

const MAX_LISTED = 30;

export function DemoAccountTab({
  tools,
  eventId,
  busy,
  run,
}: {
  tools: DemoOverview;
  eventId: string | undefined;
  busy: boolean;
  run: RunDemoAction;
}) {
  const { t } = useTranslation('admin');
  const viewer = useQuery(api.users.viewer);
  const { switchTo, leave } = useDemoAccount(eventId);
  const [search, setSearch] = useState('');

  const pick = (account: Account) =>
    run(async () => {
      await switchTo(account);
      toast.success(t('demoTools.account.switched', { name: account.name }));
    });
  // The signed-in account stays the one of its role, else the first
  const ofRole = (role: Account['role']) => {
    const accounts = tools.accounts.filter((account) =>
      role === 'organizer' && !eventId
        ? account.organizes && account.role !== 'admin'
        : account.role === role
    );
    return accounts.find((account) => account._id === viewer?._id) ?? accounts[0];
  };

  const words = search.trim().toLowerCase();
  const found = words
    ? tools.accounts.filter((account) =>
        `${account.name} ${account.email}`.toLowerCase().includes(words)
      )
    : [];

  return (
    <div className="space-y-3">
      <p className="truncate text-xs text-muted-foreground">
        {viewer
          ? t('demoTools.account.current', { name: viewer.name ?? viewer.email ?? '' })
          : t('demoTools.account.currentNone')}
      </p>
      <div className="grid grid-cols-2 gap-2">
        {ROLES.map(([role, Icon]) => {
          const account = ofRole(role);
          if (account) {
            return (
              <RoleButton
                key={role}
                icon={Icon}
                label={t(`demoTools.account.${role}`)}
                detail={account.name}
                active={viewer?._id === account._id}
                disabled={busy}
                onClick={() => void pick(account)}
              />
            );
          }
          // The administrator of the public demo has a password of their own
          if (role !== 'admin' || viewer?.systemRole === 'admin') return null;
          return (
            <RoleButton
              key={role}
              icon={Lock}
              label={t('demoTools.account.admin')}
              detail={t('demoTools.account.withPassword')}
              disabled={busy}
              onClick={() => void run(() => leave('/login'))}
            />
          );
        })}
        <RoleButton
          icon={viewer ? LogOut : CircleUser}
          label={t('demoTools.account.visitor')}
          detail={t('demoTools.account.signedOut')}
          active={viewer === null}
          disabled={busy}
          onClick={() => void run(() => leave())}
        />
      </div>
      <SearchInput
        value={search}
        onChange={(change) => setSearch(change.target.value)}
        placeholder={t('demoTools.account.search')}
        aria-label={t('demoTools.account.search')}
      />
      {words && found.length === 0 && (
        <p className="text-sm text-muted-foreground">{t('demoTools.account.empty')}</p>
      )}
      {found.length > 0 && (
        <ul className="divide-y rounded-md border">
          {found.slice(0, MAX_LISTED).map((account) => (
            <li key={account._id}>
              <button
                type="button"
                disabled={busy}
                onClick={() => void pick(account)}
                className="flex w-full cursor-pointer items-center gap-3 px-3 py-2 text-left outline-none hover:bg-accent focus-visible:bg-accent disabled:opacity-50"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{account.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {account.email}
                  </span>
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {t(`demoTools.account.${account.role}`)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function RoleButton({
  icon: Icon,
  label,
  detail,
  active = false,
  disabled,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  detail: string;
  active?: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className={cn(
        'flex min-w-0 cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-left outline-none transition-colors hover:border-primary focus-visible:ring-[3px] focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
        active && 'border-primary bg-primary/10'
      )}
    >
      <Icon className="size-4 shrink-0 text-primary" />
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium">{label}</span>
        <span className="block truncate text-xs text-muted-foreground">{detail}</span>
      </span>
    </button>
  );
}
