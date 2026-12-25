/** The example file for the import of own items (#417): it can be imported as it is. */
import { CONDITION_OPTIONS } from '../constants/records';
import i18n from '../i18n';
import { categoryName } from '../i18n/categories';
import { dateLocale } from '../i18n/format';
import { getCategoryFields } from '../shared/categoryFields';
import { isForItems } from '../shared/categoryTree';
import type { Doc } from './api/types';
import { toCsv } from './pdfTable';
import { saveFile } from './saveFile';

const text = (key: string, values?: Record<string, unknown>) =>
  i18n.t(`myImport.sample.${key}` as never, { ns: 'seller', ...values }) as string;

export function itemSampleRows(categories: readonly Doc<'categories'>[]): string[][] {
  const forItems = categories.filter((category) => isForItems(category._id, categories));
  const hasSize = (category: Doc<'categories'>) =>
    getCategoryFields(category._id, categories).some((field) => field.key === 'size');
  // One with a size and one without, so both cells are explained
  const examples = [forItems.find(hasSize), forItems.find((category) => !hasSize(category))];
  const price = (value: number) =>
    value.toLocaleString(dateLocale(), { minimumFractionDigits: 2, useGrouping: false });
  return [
    ['title', 'price', 'size', 'category', 'condition', 'description'].map((key) => text(key)),
    ...examples.flatMap((category, index) =>
      category
        ? [
            [
              text('item', { number: index + 1 }),
              price(index === 0 ? 12.5 : 3),
              hasSize(category) ? '38' : '',
              categoryName(category),
              CONDITION_OPTIONS[index === 0 ? 'very-good' : 'good'].title,
              index === 0 ? text('note') : '',
            ],
          ]
        : []
    ),
  ];
}

export async function downloadItemSample(categories: readonly Doc<'categories'>[]) {
  const blob = new Blob([toCsv(itemSampleRows(categories))], { type: 'text/csv;charset=utf-8' });
  await saveFile(blob, text('file'));
}
