import {
  AlertTriangle,
  Ban,
  Hand,
  ImageOff,
  Mail,
  Megaphone,
  MessageSquareText,
  PackageX,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { DocumentList } from '../../../components/documents/DocumentList';
import { Badge } from '../../../components/ui/badge';
import { EmptyState } from '../../../components/ui/empty-state';
import { ListSkeleton } from '../../../components/ui/loading';
import { StorageImage } from '../../../components/ui/StorageImage';
import type { MyBazaar } from '../../../hooks/useMyBazaars';
import { api } from '../../../lib/api/functions';
import { useMutation, useOptionalQuery, useQuery } from '../../../lib/api/react';
import type { MyRejection } from '../../../lib/api/types';
import { cn, formatDateTimeDE } from '../../../lib/utils';

type Entry = {
  key: string;
  icon: LucideIcon;
  title: string;
  /** Who wrote it and to whom */
  from: string;
  at?: number;
  /** Written to this person alone */
  personal?: boolean;
  important?: boolean;
  danger?: boolean;
  body: ReactNode;
};

/**
 * Everything the team told the seller about this bazaar in one list, all in the same look:
 * its messages, a note to this seller alone, items turned down, being excluded, and the
 * welcome text. The newest first. Opening it takes the red marker away; what was unread stays
 * marked as new while the page is open.
 */
export function BazaarMessages({ bazaar }: { bazaar: MyBazaar }) {
  const { t } = useTranslation(['events', 'common', 'seller']);
  const { event, seller, exclusion } = bazaar;
  const eventId = event._id;
  const broadcasts = useQuery(api.broadcasts.listEventBroadcasts, { eventId });
  const note = useOptionalQuery(api.sellerNotes.getMine, seller ? { eventId } : 'skip');
  const welcome = useOptionalQuery(api.eventSeller.getWelcome, seller ? { eventId } : 'skip');
  const rejections = useQuery(api.eventProducts.getMyRejections, seller ? { eventId } : 'skip');

  const unread = useQuery(api.broadcasts.getMyUnreadMessages, {})?.[eventId];
  const markSeen = useMutation(api.notifications.markNoticesSeen);
  const [newSince, setNewSince] = useState(Infinity);
  useEffect(() => {
    if (!unread) return;
    setNewSince((since) => Math.min(since, unread.since));
    void markSeen({ area: 'messages', eventId }).catch(() => {});
  }, [unread, eventId, markSeen]);

  if (!broadcasts) return <ListSkeleton rows={3} />;

  const text = (value: string) => (
    <p className="whitespace-pre-line [overflow-wrap:anywhere]">{value.trim()}</p>
  );
  const dated: Entry[] = [
    ...broadcasts.map((message) => ({
      key: message._id as string,
      icon: message.important ? AlertTriangle : Megaphone,
      title: message.subject,
      from:
        message.audience === 'helpers' || message.audience === 'volunteers'
          ? t('seller:inbox.toHelpers')
          : t('seller:inbox.fromTeam'),
      at: message.createdAt,
      important: message.important,
      body: (
        <>
          {text(message.body)}
          {!!message.attachments?.length && (
            <DocumentList documents={message.attachments} className="mt-3" />
          )}
        </>
      ),
    })),
    ...(rejections?.length
      ? [
          {
            key: 'rejections',
            icon: PackageX,
            title: t('seller:rejections.title', { count: rejections.length }),
            from: t('seller:inbox.fromTeam'),
            personal: true,
            at: Math.max(...rejections.map((rejection) => rejection.rejectedAt)),
            body: <Rejections rejections={rejections} />,
          },
        ]
      : []),
    ...(note
      ? [
          {
            key: 'note',
            icon: MessageSquareText,
            title: t('noteFromTeam.title'),
            from: t('seller:inbox.fromTeam'),
            personal: true,
            at: note.updatedAt,
            body: text(note.text),
          },
        ]
      : []),
  ].sort((a, b) => (b.at ?? 0) - (a.at ?? 0));

  const entries: Entry[] = [
    ...(exclusion
      ? [
          {
            key: 'excluded',
            icon: Ban,
            title: t('join.excluded'),
            from: t('seller:inbox.fromTeam'),
            personal: true,
            danger: true,
            at: exclusion.excludedAt,
            body: (
              <>
                {exclusion.reason && (
                  <p>{t('join.excludedReason', { reason: exclusion.reason })}</p>
                )}
                {seller && <p>{t('join.excludedHandedIn')}</p>}
              </>
            ),
          },
        ]
      : []),
    ...dated,
    // Everybody got it when joining: the start of the mailbox
    ...(welcome
      ? [
          {
            key: 'welcome',
            icon: Hand,
            title: t('seller:inbox.welcome'),
            from: t('seller:inbox.fromTeam'),
            body: text(welcome),
          },
        ]
      : []),
  ];

  if (entries.length === 0) {
    return (
      <EmptyState icon={Mail} title={t('seller:inbox.empty')} text={t('seller:inbox.emptyText')} />
    );
  }
  return (
    <ul className="divide-y overflow-hidden rounded-xl border bg-card shadow-xs">
      {entries.map((entry) => (
        <MessageRow
          key={entry.key}
          entry={entry}
          isNew={entry.at !== undefined && entry.at >= newSince}
        />
      ))}
    </ul>
  );
}

function MessageRow({ entry, isNew }: { entry: Entry; isNew: boolean }) {
  const { t } = useTranslation(['events', 'common', 'seller']);
  const { icon: Icon } = entry;
  return (
    <li className={cn('flex gap-3 p-4 sm:gap-4 sm:p-5', isNew && 'bg-primary/[0.04]')}>
      <span
        aria-hidden
        className={cn(
          'flex size-9 shrink-0 items-center justify-center rounded-full',
          entry.danger
            ? 'bg-destructive/10 text-destructive'
            : entry.important
              ? 'bg-warning-soft text-warning-soft-foreground'
              : 'bg-primary/10 text-primary'
        )}
      >
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className="min-w-0 font-semibold [overflow-wrap:anywhere]">{entry.title}</h3>
          {isNew && <Badge variant="danger">{t('common:broadcasts.new')}</Badge>}
          {entry.important && <Badge variant="warning">{t('common:broadcasts.important')}</Badge>}
          {entry.personal && <Badge variant="outline">{t('seller:inbox.onlyYou')}</Badge>}
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {[entry.from, entry.at !== undefined && formatDateTimeDE(entry.at)]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <div className="mt-2 space-y-1 text-sm leading-relaxed">{entry.body}</div>
      </div>
    </li>
  );
}

/** The seller's items that were not handed in on time and so turned down */
function Rejections({ rejections }: { rejections: MyRejection[] }) {
  const { t } = useTranslation(['events', 'seller']);
  return (
    <>
      <p>{t('seller:rejections.hint', { count: rejections.length })}</p>
      <ul className="flex flex-wrap gap-2 pt-1">
        {rejections.map((rejection) => (
          <li
            key={rejection.productId}
            className="flex min-w-0 max-w-full items-center gap-2 rounded-lg border bg-muted/30 py-1 pl-1 pr-3"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted">
              {rejection.image ? (
                <StorageImage
                  storageId={rejection.image}
                  sizes="32px"
                  alt=""
                  className="h-full w-full object-cover"
                />
              ) : (
                <ImageOff className="h-4 w-4 text-muted-foreground" />
              )}
            </span>
            <span className="truncate">{rejection.title}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
