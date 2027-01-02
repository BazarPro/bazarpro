import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NativeSelect } from '../../../../../components/ui/native-select';
import { dateLocale } from '../../../../../i18n/format';
import { cn, formatDateDEShort, formatPrice } from '../../../../../lib/utils';
import { formatBerlinTime } from '../../../../../shared/berlinTime';
import { daysOf, niceTop, type HalfHour } from './halfHours';

const euro = (value: number) => `${formatPrice(value)} €`;
const whole = (value: number) =>
  `${value.toLocaleString(dateLocale(), { maximumFractionDigits: 0 })} €`;

/** The takings per half hour of one day as bars: when the rush was, and whether it goes on */
export function HalfHourBars({
  timeline,
  over = false,
}: {
  timeline: HalfHour[];
  /** The sale has ended, so the best half hour stays the best */
  over?: boolean;
}) {
  const { t } = useTranslation('organizer');
  const days = daysOf(timeline);
  const [chosen, setChosen] = useState<number>();
  /** The bar under the pointer or the finger */
  const [active, setActive] = useState<number>();
  const day = days.find((one) => one.day === chosen) ?? days.at(-1);
  if (!day) return null;
  const top = niceTop(Math.max(...day.slots.map((slot) => slot.revenue)));
  const best = day.slots.reduce((a, b) => (b.revenue > a.revenue ? b : a));
  const shown = day.slots.find((slot) => slot.at === active);
  const range = (at: number) =>
    t('live.range', { from: formatBerlinTime(at), to: formatBerlinTime(at + 30 * 60_000) });
  // At most about eight times below the bars, whatever the day's length
  const every = Math.ceil(day.slots.length / 8);
  return (
    <figure className="min-w-0" data-testid="half-hours">
      <figcaption className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-extrabold">{t('live.perHalfHour')}</h2>
        {days.length > 1 && (
          <NativeSelect
            aria-label={t('live.day')}
            className="w-auto"
            value={day.day}
            onChange={(event) => setChosen(Number(event.target.value))}
          >
            {days.map((one) => (
              <option key={one.day} value={one.day}>
                {formatDateDEShort(one.day)}
              </option>
            ))}
          </NativeSelect>
        )}
      </figcaption>
      {/* What the bar says, at a fixed place: a finger would cover a bubble over it */}
      <p className="mb-2 min-h-6 text-sm tabular-nums" aria-hidden>
        <span className="font-semibold">{euro((shown ?? best).revenue)}</span>{' '}
        <span className="text-muted-foreground">
          · {range((shown ?? best).at)} · {t('cashiers.items', { count: (shown ?? best).items })}
          {!shown && ` · ${t(over ? 'live.bestOver' : 'live.best')}`}
        </span>
      </p>
      <div aria-hidden className="mt-4 flex gap-2 text-xs tabular-nums text-muted-foreground">
        <div className="flex h-44 w-12 shrink-0 flex-col justify-between text-right">
          {[top, top / 2, 0].map((value) => (
            <span key={value} className="-translate-y-1/2 whitespace-nowrap last:translate-y-1/2">
              {whole(value)}
            </span>
          ))}
        </div>
        <div className="min-w-0 flex-1" onPointerLeave={() => setActive(undefined)}>
          <div className="relative h-44">
            {[0, 50, 100].map((at) => (
              <span
                key={at}
                className="absolute inset-x-0 border-t border-foreground/10"
                style={{ bottom: `${at}%` }}
              />
            ))}
            <div className="absolute inset-0 flex items-end gap-0.5">
              {day.slots.map((slot) => (
                <span
                  key={slot.at}
                  className="flex h-full min-w-0 flex-1 cursor-default items-end justify-center"
                  onPointerEnter={() => setActive(slot.at)}
                  onPointerDown={() => setActive(slot.at)}
                >
                  <span
                    className={cn(
                      'w-full max-w-7 rounded-t-[4px] bg-primary transition-opacity',
                      active !== undefined && active !== slot.at && 'opacity-45'
                    )}
                    // Nothing sold: a hairline, so the gap reads as a quiet half hour
                    style={{
                      height: slot.revenue > 0 ? `max(3px, ${(slot.revenue / top) * 100}%)` : 1,
                    }}
                  />
                </span>
              ))}
            </div>
          </div>
          <div className="mt-1.5 flex gap-0.5">
            {day.slots.map((slot, index) => (
              <span key={slot.at} className="flex min-w-0 flex-1 justify-center">
                {index % every === 0 && (
                  <span
                    className={cn(
                      'flex w-0 whitespace-nowrap',
                      // The last ones end at their bar: centred they stick out of the page
                      index > day.slots.length * 0.8 ? 'justify-end' : 'justify-center'
                    )}
                  >
                    {formatBerlinTime(slot.at)}
                  </span>
                )}
              </span>
            ))}
          </div>
        </div>
      </div>
      {/* A table ignores the width of sr-only and would widen the page */}
      <div className="sr-only">
        <table>
          <caption>{t('live.perHalfHour')}</caption>
          <tbody>
            {day.slots.map((slot) => (
              <tr key={slot.at}>
                <th scope="row">{range(slot.at)}</th>
                <td>{euro(slot.revenue)}</td>
                <td>{t('cashiers.items', { count: slot.items })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
