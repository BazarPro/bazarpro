import { PageHeader } from '../../../../components/ui/page-header';
import {
  ChevronDown,
  EllipsisVertical,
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
        // One row on a phone: the new item wide, printing as an icon, the rest in a menu
        <div className="flex gap-2 max-sm:w-full sm:flex-wrap">
          {leftoversPath && (
            <Button asChild size="lg" variant="outline" className="max-sm:hidden">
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
                  <span className="max-sm:sr-only">{t('labels.print')}</span>
                  <ChevronDown className="h-4 w-4 opacity-60 sm:ml-1" />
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
            <Button
              size="lg"
              variant="outline"
              className="max-sm:has-[>svg]:px-3"
              onClick={onPrintLabels}
            >
              <Printer className="h-5 w-5 sm:mr-2" />
              <span className="max-sm:sr-only">{t('labels.open')}</span>
            </Button>
          ) : (
            onPrintBasketLabel && (
              <Button
                size="lg"
                variant="outline"
                className="max-sm:has-[>svg]:px-3"
                title={t('labels.basketHint')}
                onClick={onPrintBasketLabel}
              >
                <ShoppingBasket className="h-5 w-5 sm:mr-2" />
                <span className="max-sm:sr-only">{t('labels.basket')}</span>
              </Button>
            )
          )}
          <Button size="lg" variant="outline" className="max-sm:hidden" onClick={onImport}>
            <FileUp className="mr-2 h-5 w-5" aria-hidden />
            {t('header.import')}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="lg"
                variant="outline"
                className="has-[>svg]:px-3 sm:hidden"
                aria-label={t('header.more')}
              >
                <EllipsisVertical className="h-5 w-5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {leftoversPath && (
                <DropdownMenuItem asChild>
                  <Link to={leftoversPath}>
                    <PackageOpen className="h-4 w-4" />
                    {t('page.open', { ns: 'leftovers' })}
                  </Link>
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={onImport}>
                <FileUp className="h-4 w-4" />
                {t('header.import')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            size="lg"
            className="max-sm:order-first max-sm:flex-1"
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
