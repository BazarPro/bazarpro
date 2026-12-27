import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Id, SourceSeller } from '../../lib/api/types';
import { cn } from '../../lib/utils';
import { SellerNumberBadge } from '../sellers/SellerNumberBadge';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { SearchInput } from '../ui/search-input';
import { canCome } from './sourceSellers';

/**
 * Which sellers of an earlier bazaar come along (#418), with what would go differently for
 * each: a number already taken, or no place left. Nothing happens before the button below.
 */
export function SellerPicker({
  people,
  value,
  onChange,
  numbered,
  places,
}: {
  people: readonly SourceSeller[];
  value: ReadonlySet<Id<'users'>>;
  onChange: (value: Set<Id<'users'>>) => void;
  /** The labels show the seller number: only then it comes along */
  numbered: boolean;
  /** Places left at the new bazaar; undefined without a limit */
  places?: number;
}) {
  const { t } = useTranslation('organizer');
  const [search, setSearch] = useState('');
  const possible = useMemo(() => people.filter(canCome), [people]);
  const active = possible.filter((person) => person.active);
  const query = search.trim().toLowerCase();
  const shown = people.filter(
    (person) =>
      !query ||
      person.name.toLowerCase().includes(query) ||
      (numbered && String(person.number ?? '') === query.replace(/^nr\.?\s*/, ''))
  );
  const chosen = possible.filter((person) => value.has(person.userId));
  const renumbered = numbered
    ? chosen.filter((person) => person.conflict === 'numberTaken').length
    : 0;
  const pick = (list: SourceSeller[]) => onChange(new Set(list.map((person) => person.userId)));
  const same = (list: SourceSeller[]) =>
    chosen.length === list.length && list.every((person) => value.has(person.userId));

  const note = (person: SourceSeller) => {
    if (person.conflict && person.conflict !== 'numberTaken')
      return t(`regulars.pick.${person.conflict}`);
    return (
      [
        person.conflict && numbered && t('regulars.pick.numberTaken'),
        person.withoutAccount && t('regulars.pick.withoutAccount'),
        !person.active && t('regulars.pick.inactive'),
      ]
        .filter(Boolean)
        .join(' · ') || undefined
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['all', possible],
            // Everybody handed something in, or nobody: no choice of its own
            ...(active.length > 0 && active.length < possible.length
              ? ([['active', active]] as const)
              : []),
            ['none', []],
          ] as [string, SourceSeller[]][]
        ).map(([key, list]) => (
          <Button
            key={key}
            type="button"
            size="sm"
            variant="outline"
            aria-pressed={same(list)}
            className={cn(
              same(list) && 'border-primary bg-primary/10 text-primary dark:text-foreground'
            )}
            onClick={() => pick(list)}
          >
            {t(`regulars.pick.${key as 'all' | 'active' | 'none'}`, { count: list.length })}
          </Button>
        ))}
      </div>
      {people.length > 8 && (
        <SearchInput
          placeholder={t('regulars.pick.search')}
          aria-label={t('regulars.pick.search')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      )}
      <ul
        aria-label={t('regulars.pick.list')}
        className="max-h-64 divide-y overflow-y-auto overscroll-contain rounded-lg border"
      >
        {shown.map((person) => {
          const possibleHere = canCome(person);
          const hint = note(person);
          return (
            <li key={person.userId}>
              <label
                className={cn(
                  'flex items-center gap-3 px-3 py-2.5 text-sm',
                  possibleHere ? 'cursor-pointer hover:bg-muted/50' : 'text-muted-foreground'
                )}
              >
                <Checkbox
                  checked={possibleHere && value.has(person.userId)}
                  disabled={!possibleHere}
                  onCheckedChange={(checked) => {
                    const next = new Set(value);
                    if (checked === true) next.add(person.userId);
                    else next.delete(person.userId);
                    onChange(next);
                  }}
                />
                {numbered && (
                  <span className="w-14 shrink-0">
                    <SellerNumberBadge number={person.number} />
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block break-words font-medium">{person.name}</span>
                  {hint && (
                    <span
                      className={cn(
                        'block text-xs',
                        person.conflict === 'numberTaken' && numbered
                          ? 'text-warning-soft-foreground'
                          : 'text-muted-foreground'
                      )}
                    >
                      {hint}
                    </span>
                  )}
                </span>
              </label>
            </li>
          );
        })}
        {shown.length === 0 && (
          <li className="px-3 py-4 text-sm text-muted-foreground">{t('regulars.noneShown')}</li>
        )}
      </ul>
      <p
        role="status"
        className={cn(
          'text-sm text-muted-foreground',
          places !== undefined && chosen.length > places && 'text-warning-soft-foreground'
        )}
      >
        {[
          t('regulars.pick.chosen', { count: chosen.length }),
          places !== undefined && t('regulars.pick.places', { count: places }),
          renumbered > 0 && t('regulars.pick.renumbered', { count: renumbered }),
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
    </div>
  );
}
