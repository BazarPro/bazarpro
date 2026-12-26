import type { DateKind, ExtraDate } from '../shared/eventFeatures';
import type { Doc } from './api/types';

type StoredLogistics = NonNullable<Doc<'events'>['sellerLogistics']>;

export interface LogisticsForm {
  dropoffStart: string;
  dropoffEnd: string;
  pickupStart: string;
  pickupEnd: string;
  /** Switched off: no drop-off (setup) times, whatever the fields hold */
  dropoffOff?: boolean;
  /** Switched off: no pickup (teardown) times */
  pickupOff?: boolean;
}

/** datetime-local values of the event form → timestamps; empty or switched-off ones are left out. */
export function logisticsFromForm(logistics: LogisticsForm): StoredLogistics {
  const time = (value: string) => (value ? new Date(value).getTime() : undefined);
  const dropoff = !logistics.dropoffOff;
  const pickup = !logistics.pickupOff;
  return {
    dropoffStart: dropoff ? time(logistics.dropoffStart) : undefined,
    dropoffEnd: dropoff ? time(logistics.dropoffEnd) : undefined,
    pickupStart: pickup ? time(logistics.pickupStart) : undefined,
    pickupEnd: pickup ? time(logistics.pickupEnd) : undefined,
  };
}

/** A further date as the form holds it. */
export interface DateForm {
  /** Empty: something else, only announced under its label */
  kind?: DateKind | '';
  label: string;
  start: string;
  end: string;
  place?: string;
}

export const isComplete = ({ start, end }: DateForm) => !!start && !!end;

export function datesFromForm(dates: readonly DateForm[]): ExtraDate[] {
  return dates.map(({ kind, label, start, end, place }) => ({
    kind: kind || undefined,
    label: label.trim(),
    start: new Date(start).getTime(),
    end: new Date(end).getTime(),
    place: place?.trim() || undefined,
  }));
}
