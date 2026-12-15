import { useTranslation } from 'react-i18next';
import { PrintedLabel } from '@app/components/products/PrintedLabel';
import { EXAMPLE_SORT_CODE } from '@app/components/illustrations/PhoneFrame';
import { labelItems } from './labelItems';

export function ExampleLabel({ example }: { example: (typeof labelItems)[number] }) {
  const { t } = useTranslation('landing');
  const { item, size, price } = example;
  return (
    <PrintedLabel
      format="small"
      className="mx-auto w-full max-w-64 rounded-md shadow-lg ring-1 ring-black/10"
      label={{
        title: t(`features.highlights.labels.${item}`),
        size,
        price,
        sortCode: EXAMPLE_SORT_CODE,
      }}
    />
  );
}
