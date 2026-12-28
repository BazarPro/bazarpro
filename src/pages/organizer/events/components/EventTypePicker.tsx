import { Check, ChevronRight, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { MarketPoster } from '../../../../components/illustrations/MarketScene';
import { ImageWithFallback } from '../../../../components/ui/image-with-fallback';
import { LinkList, LinkRow } from '../../../../components/ui/link-list';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../components/ui/select';
import type { Doc } from '../../../../lib/api/types';
import { EVENT_TYPES, type EventTypeId } from '../../../../lib/eventTypes';
import { formatDateDE } from '../../../../lib/utils';

const PICTURE = 'aspect-[4/3] w-20 shrink-0 overflow-hidden rounded-lg sm:w-28';

/**
 * First step of the creation wizard, a list to pick from: the last bazaar once more, a kind
 * of bazaar with everything usual filled in, or a start without a template. Every row goes
 * on by itself, so there is no button here.
 */
export function EventTypePicker({
  selected,
  onPick,
  pastEvents = [],
  onCopy,
  onSkip,
}: {
  selected?: EventTypeId;
  onPick: (id: EventTypeId) => void;
  /** The latest first */
  pastEvents?: Pick<Doc<'events'>, '_id' | 'title' | 'startDate' | 'coverImage'>[];
  onCopy: (eventId: string) => void;
  onSkip: () => void;
}) {
  const { t } = useTranslation('organizer');
  const [last, ...older] = pastEvents;

  return (
    <div className="space-y-8">
      {last && (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => onCopy(last._id)}
            data-testid="repeat-last"
            className="group flex w-full cursor-pointer items-center gap-4 rounded-2xl bg-primary/10 p-3 text-left outline-none transition-colors hover:bg-primary/15 focus-visible:ring-[3px] focus-visible:ring-ring sm:p-4 dark:bg-primary/20 dark:hover:bg-primary/30"
          >
            <span className={PICTURE}>
              <ImageWithFallback
                storageId={last.coverImage}
                sizes="112px"
                alt=""
                className="size-full object-cover"
              />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-lg font-bold leading-snug">{t('form.repeatLast')}</span>
              <span className="block font-medium wrap-anywhere">
                {last.title}, {formatDateDE(last.startDate)}
              </span>
              <span className="block text-sm text-muted-foreground max-sm:hidden">
                {t('form.templateHint')}
              </span>
            </span>
            <ChevronRight className="size-5 shrink-0 transition-transform group-hover:translate-x-0.5" />
          </button>
          {older.length > 0 && (
            <Select value="" onValueChange={onCopy}>
              <SelectTrigger
                aria-label={t('form.chooseTemplate')}
                className="w-full border-transparent bg-transparent text-muted-foreground shadow-none sm:w-auto dark:bg-transparent"
              >
                <SelectValue placeholder={t('form.chooseTemplate')} />
              </SelectTrigger>
              <SelectContent>
                {older.map((event) => (
                  <SelectItem key={event._id} value={event._id}>
                    {event.title}, {formatDateDE(event.startDate)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      )}

      <section aria-labelledby="with-template">
        <h3 id="with-template" className="mb-3 text-xl font-extrabold">
          {t('form.withTemplate')}
        </h3>
        <LinkList>
          {EVENT_TYPES.map((type) => {
            const highlights = t(`eventTypes.${type.id}.highlights`, {
              returnObjects: true,
            }) as string[];
            return (
              <LinkRow
                key={type.id}
                onClick={() => onPick(type.id)}
                aria-pressed={selected === type.id}
                leading={<MarketPoster kind={type.item} className={PICTURE} />}
                title={<span className="text-lg">{t(`eventTypes.${type.id}.title`)}</span>}
                text={[
                  t('eventTypes.commission', { percent: type.commission }),
                  ...highlights,
                ].join(', ')}
                trailing={
                  selected === type.id && (
                    <span className="flex size-7 items-center justify-center rounded-full bg-primary text-primary-foreground">
                      <Check className="size-4" />
                    </span>
                  )
                }
              />
            );
          })}
          <LinkRow
            onClick={onSkip}
            data-testid="without-template"
            leading={
              <span
                className={`${PICTURE} flex items-center justify-center border-2 border-dashed text-muted-foreground`}
              >
                <Plus className="size-6" aria-hidden />
              </span>
            }
            title={<span className="text-lg">{t('wizard.withoutType')}</span>}
            text={t('wizard.withoutTypeText')}
          />
        </LinkList>
      </section>
    </div>
  );
}
