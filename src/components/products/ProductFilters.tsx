import { SearchInput } from '../ui/search-input';
import type { CategoryTranslations } from '../../lib/api/types';
import { CategorySelectItems } from './CategorySelectItems';
import { SlidersHorizontal, CheckSquare } from 'lucide-react';
import { useMemo, useState, useEffect } from 'react';
import { amountText } from '../../lib/amountText';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { useTranslation } from 'react-i18next';
import { ViewModeToggle } from './ViewModeToggle';
import type { ProductViewMode } from '../../lib/productDisplay';

interface ProductFiltersProps {
  searchTerm: string;
  onSearchChange: (value: string) => void;
  filterEvent?: string;
  onFilterEventChange?: (value: string) => void;
  events?: { _id: string; title: string }[];
  eventSelectionMode?: boolean;
  filterStatus?: string;
  onFilterStatusChange?: (value: string) => void;
  sortBy: string;
  onSortChange: (value: string) => void;
  showEventFilter?: boolean;
  showStatusFilter?: boolean;
  minPrice?: string;
  onMinPriceChange?: (value: string) => void;
  maxPrice?: string;
  onMaxPriceChange?: (value: string) => void;
  filterCategory?: string;
  onFilterCategoryChange?: (value: string) => void;
  categories?: {
    _id: string;
    label: string;
    parentCategory?: string;
    translations?: CategoryTranslations;
  }[];
  showBulkSelection?: boolean;
  onToggleBulkSelection?: () => void;
  /** Tiles or list; the toggle shows with a handler */
  viewMode?: ProductViewMode;
  onViewModeChange?: (mode: ProductViewMode) => void;
  /** Sort options besides the standard ones, e.g. newest first */
  extraSortOptions?: { value: string; label: string }[];
  /** The sort order that is not counted as a chosen filter */
  defaultSort?: string;
  /** The status that is not counted as a chosen filter */
  defaultStatus?: string;
}

export function ProductFilters({
  searchTerm,
  onSearchChange,
  filterEvent,
  onFilterEventChange,
  events = [],
  eventSelectionMode = false,
  filterStatus,
  onFilterStatusChange,
  sortBy,
  onSortChange,
  showEventFilter = true,
  showStatusFilter = true,
  minPrice,
  onMinPriceChange,
  maxPrice,
  onMaxPriceChange,
  filterCategory,
  onFilterCategoryChange,
  categories = [],
  showBulkSelection,
  onToggleBulkSelection,
  viewMode,
  onViewModeChange,
  extraSortOptions = [],
  defaultSort,
  defaultStatus = 'all',
}: ProductFiltersProps) {
  const { t } = useTranslation('product');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const hasAdvancedFilterSelection = useMemo(
    () =>
      (showEventFilter && filterEvent && filterEvent !== 'all') ||
      (showStatusFilter &&
        filterStatus &&
        filterStatus !== 'all' &&
        filterStatus !== defaultStatus) ||
      (filterCategory && filterCategory !== 'all') ||
      (sortBy &&
        (defaultSort ? sortBy !== defaultSort : sortBy !== 'name' && sortBy !== 'discount')) ||
      !!minPrice ||
      !!maxPrice,
    [
      showEventFilter,
      filterEvent,
      showStatusFilter,
      filterStatus,
      filterCategory,
      sortBy,
      defaultSort,
      defaultStatus,
      minPrice,
      maxPrice,
    ]
  );

  useEffect(() => {
    if (eventSelectionMode || showBulkSelection) {
      setShowAdvancedFilters(false);
    }
  }, [eventSelectionMode, showBulkSelection]);

  return (
    <div className="mb-4 rounded-xl border bg-card/95 p-3 sm:p-4">
      <div className="flex items-center gap-2">
        <SearchInput
          className="flex-1"
          placeholder={t('filters.search')}
          value={searchTerm}
          onChange={(e) => onSearchChange(e.target.value)}
        />
        <div className="flex items-center gap-2">
          {viewMode && onViewModeChange && (
            <ViewModeToggle value={viewMode} onChange={onViewModeChange} />
          )}
          <Button
            type="button"
            variant={showAdvancedFilters || hasAdvancedFilterSelection ? 'soft' : 'outline'}
            className="h-9 w-9 p-0 sm:h-9 sm:w-auto sm:px-3"
            onClick={() => setShowAdvancedFilters((prev) => !prev)}
            aria-label={showAdvancedFilters ? t('filters.hide') : t('filters.show')}
          >
            <SlidersHorizontal className="h-4 w-4 sm:mr-2" />
            <span className="hidden sm:inline">
              {showAdvancedFilters ? t('filters.hide') : t('filters.show')}
            </span>
          </Button>
          {onToggleBulkSelection && (
            <Button
              type="button"
              variant={showBulkSelection ? 'soft' : 'outline'}
              className="h-9 w-9 p-0 sm:h-9 sm:w-auto sm:px-3"
              onClick={onToggleBulkSelection}
              aria-label={t('filters.multiSelect')}
            >
              <CheckSquare className="h-4 w-4 sm:mr-2" />
              <span className="hidden sm:inline">{t('filters.multiSelect')}</span>
            </Button>
          )}
        </div>
      </div>

      {showAdvancedFilters && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mt-4">
          {showEventFilter && onFilterEventChange && (
            <Select value={filterEvent} onValueChange={onFilterEventChange}>
              <SelectTrigger>
                <SelectValue placeholder={t('filters.event')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('filters.allEvents')}</SelectItem>
                {events.map((event) => (
                  <SelectItem key={event._id} value={event._id}>
                    {event.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {onFilterCategoryChange && (
            <Select value={filterCategory} onValueChange={onFilterCategoryChange}>
              <SelectTrigger>
                <SelectValue placeholder={t('filters.category')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('filters.allCategories')}</SelectItem>
                <CategorySelectItems categories={categories} />
              </SelectContent>
            </Select>
          )}

          {showStatusFilter && onFilterStatusChange && (
            <Select value={filterStatus} onValueChange={onFilterStatusChange}>
              <SelectTrigger>
                <SelectValue placeholder={t('filters.status')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('filters.allStatus')}</SelectItem>
                <SelectItem value="available">{t('filters.available')}</SelectItem>
                <SelectItem value="sold">{t('filters.sold')}</SelectItem>
                <SelectItem value="labelMissing">{t('filters.labelMissing')}</SelectItem>
              </SelectContent>
            </Select>
          )}

          <Select value={sortBy} onValueChange={onSortChange}>
            <SelectTrigger className="justify-start">
              <span className="mr-1 text-xs text-muted-foreground">{t('filters.sortBy')}</span>
              <SelectValue placeholder={t('filters.choose')} />
            </SelectTrigger>
            <SelectContent>
              {extraSortOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
              <SelectItem value="discount">{t('filters.discount')}</SelectItem>
              <SelectItem value="name">{t('filters.name')}</SelectItem>
              <SelectItem value="price-asc">{t('filters.priceAsc')}</SelectItem>
              <SelectItem value="price-desc">{t('filters.priceDesc')}</SelectItem>
            </SelectContent>
          </Select>

          {onMinPriceChange && (
            <Input
              inputMode="decimal"
              placeholder={t('filters.minPrice')}
              value={minPrice}
              onChange={(e) => {
                const text = amountText(e.target.value);
                if (text !== null) onMinPriceChange(text);
              }}
            />
          )}

          {onMaxPriceChange && (
            <Input
              inputMode="decimal"
              placeholder={t('filters.maxPrice')}
              value={maxPrice}
              onChange={(e) => {
                const text = amountText(e.target.value);
                if (text !== null) onMaxPriceChange(text);
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
