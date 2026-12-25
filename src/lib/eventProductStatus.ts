import type { ItemStatus } from '../shared/constants';
import { STATUS_OPTIONS } from '../constants/records';

export function isItemStatus(status: string | undefined): status is ItemStatus {
  return status !== undefined && Object.prototype.hasOwnProperty.call(STATUS_OPTIONS, status);
}

export function getEventProductStatusTitle(status: string): string {
  return isItemStatus(status) ? STATUS_OPTIONS[status].title : status;
}

/**
 * What visitors see of a bazaar's offer, in the preview and in the full list alike: only
 * items handed in and not sold yet. Announced items may never arrive, so the offer fills
 * up with the drop-off and the start of the bazaar.
 */
export function isOnOffer(product: { sold?: boolean; status: string }): boolean {
  return product.status === 'available' && !product.sold;
}
