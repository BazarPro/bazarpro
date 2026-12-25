import { PageHeader } from '../../../../components/ui/page-header';
import {
  ChevronDown,
  FileUp,
  PackageOpen,
  Plus,
  Printer,
  ShoppingBasket,
  Tags,
} from 'lucide-react';
import { Button } from '../../../../components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../../components/ui/dropdown-menu';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

/**
 * Header section for the My Products page: title and actions.
 */

interface MyProductsPageHeaderProps {
  onCreateProduct: () => void;
  /** Items from a CSV or Excel file (#417) */
  onImport: () => void;
  /** Missing while there is nothing to label */
  onPrintLabels?: () => void;
  /** Missing without a sorting mark or a bazaar with universal labels */
  onPrintBasketLabel?: () => void;
  /** Where the seller says what happens to unsold items; missing without a bazaar */
  leftoversPath?: string;
}

export function MyProductsPageHeader({
  onCreateProduct,
  onImport,
  onPrintLabels,
  onPrintBasketLabel,
  leftoversPath,
}: MyProductsPageHeaderProps) {
  const { t } = useTranslation('seller');
  return (
    <PageHeader
      className="mb-8"
      title={t('header.title')}
      actions={
        <div className="flex flex-wrap gap-2">
          {leftoversPath && (
            <Button asChild size="lg" variant="outline">
              <Link to={leftoversPath} title={t('page.open', { ns: 'leftovers' })}>
                <PackageOpen className="mr-2 h-5 w-5" />
                {t('page.openShort', { ns: 'leftovers' })}
              </Link>
            </Button>
          )}
          {onPrintLabels && onPrintBasketLabel ? (
            // Both kinds: one button with a menu keeps the header short
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="lg" variant="outline" className="max-sm:has-[>svg]:px-3">
                  <Printer className="h-5 w-5 sm:mr-2" />
                  {t('labels.print')}
                  <ChevronDown className="ml-1 h-4 w-4 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={onPrintLabels}>
                  <Tags className="h-4 w-4" />
                  {t('labels.printItems')}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={onPrintBasketLabel} title={t('labels.basketHint')}>
                  <ShoppingBasket className="h-4 w-4" />
                  {t('labels.printBasket')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : onPrintLabels ? (
            <Button size="lg" variant="outline" onClick={onPrintLabels}>
              <Printer className="mr-2 h-5 w-5" />
              {t('labels.open')}
            </Button>
          ) : (
            onPrintBasketLabel && (
              <Button
                size="lg"
                variant="outline"
                title={t('labels.basketHint')}
                onClick={onPrintBasketLabel}
              >
                <ShoppingBasket className="mr-2 h-5 w-5" />
                {t('labels.basket')}
              </Button>
            )
          )}
          {/* Only the icon on a phone: the three buttons fit in one row */}
          <Button size="lg" variant="outline" className="max-sm:has-[>svg]:px-3" onClick={onImport}>
            <FileUp className="h-5 w-5 sm:mr-2" aria-hidden />
            <span className="max-sm:sr-only">{t('header.import')}</span>
          </Button>
          <Button
            size="lg"
            className="max-sm:has-[>svg]:px-3"
            onClick={onCreateProduct}
            data-onboarding-id="my-products-new-product"
          >
            <Plus className="h-5 w-5 sm:mr-2" />
            {t('header.newProduct')}
          </Button>
        </div>
      }
    />
  );
}
