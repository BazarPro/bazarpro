import type { VendorWithCalculations } from '../../lib/api/types';
import { HELPER_PERMISSIONS, type HelperPermission } from '../../shared/constants';
import type { VolunteerEntry, VolunteerTask } from '../../shared/volunteers';

/** Who signed up: the seller's name, or the name typed for someone without an account */
export function entryName(entry: VolunteerEntry, vendors: VendorWithCalculations[]): string {
  if (entry.guest) return entry.guest;
  const vendor = vendors.find((v) => v._id === entry.userId);
  return vendor?.name ?? vendor?.email ?? '–';
}

/** What a helper may do in the app; nothing for everybody else */
export const rightsOf = (vendor: VendorWithCalculations): readonly HelperPermission[] =>
  vendor.isHelper ? (vendor.helperPermissions ?? HELPER_PERMISSIONS) : [];

/**
 * Helps without selling (#471): no seller number, so no items, fees or settlement either.
 * They may start to sell any time.
 */
export const helpsOnly = (
  vendor: Pick<VendorWithCalculations, 'isHelper' | 'sells' | 'sellerNumber' | 'excluded'>
) => vendor.isHelper && !vendor.sells && vendor.sellerNumber === undefined && !vendor.excluded;

/** Rights the helper only has through a shift of the volunteer plan */
export const isShiftRight = (vendor: VendorWithCalculations, right: HelperPermission) =>
  !!vendor.shiftPermissions?.includes(right) && !vendor.ownPermissions?.includes(right);

/** The shift gives rights in the app, and the organizer has not released them yet */
export function needsRelease(
  entry: VolunteerEntry,
  task: VolunteerTask,
  vendors: VendorWithCalculations[],
  ownerId: string
): boolean {
  if (!task.permissions.length || entry.released || !entry.userId) return false;
  const vendor = vendors.find((v) => v._id === entry.userId);
  // Rights need an account; the owner has them all
  return !!vendor && !vendor.managedByEventId && !vendor.excluded && vendor._id !== ownerId;
}

export type Helper = {
  key: string;
  name: string;
  /** Missing for guests without account */
  vendor?: VendorWithCalculations;
  owner: boolean;
  tasks: string[];
  rights: readonly HelperPermission[];
};

/** Everybody who helps: with rights in the app, in the plan, or both. Rights come first. */
export function helpersOf({
  entries,
  tasks,
  vendors,
  ownerId,
}: {
  entries: VolunteerEntry[];
  tasks: VolunteerTask[];
  vendors: VendorWithCalculations[];
  ownerId: string;
}): Helper[] {
  const helpers = new Map<string, Helper>();
  const add = (key: string, name: string, vendor?: VendorWithCalculations) => {
    const known = helpers.get(key);
    if (known) return known;
    const helper: Helper = {
      key,
      name,
      vendor,
      owner: key === ownerId,
      tasks: [],
      rights: vendor ? rightsOf(vendor) : [],
    };
    helpers.set(key, helper);
    return helper;
  };
  for (const vendor of vendors) {
    if (vendor.isHelper) add(vendor._id, vendor.name ?? vendor.email ?? '–', vendor);
  }
  for (const entry of entries) {
    const title = tasks.find((task) => task.id === entry.taskId)?.title;
    // The same guest in two shifts is one person: by address, or by the name written down
    const key = entry.userId ?? `guest ${entry.guestEmail ?? entry.guest?.toLowerCase()}`;
    const vendor = vendors.find((v) => v._id === entry.userId);
    const helper = add(key, entryName(entry, vendors), vendor);
    if (title && !helper.tasks.includes(title)) helper.tasks.push(title);
  }
  return [...helpers.values()].sort(
    (a, b) =>
      Number(!!b.vendor?.isHelper) - Number(!!a.vendor?.isHelper) || a.name.localeCompare(b.name)
  );
}
