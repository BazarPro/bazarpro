import { ArrowRight, FileQuestion, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '../../../components/ui/button';
import { ErrorState } from '../../../components/ui/error-state';

/** An address that leads nowhere: says so, and offers the two ways on instead of the start page. */
export function NotFoundPage() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  return (
    <ErrorState
      icon={FileQuestion}
      title={t('notFound.title')}
      description={t('notFound.text', { path: pathname })}
    >
      <Button asChild className="h-auto min-h-9 whitespace-normal py-2">
        <Link to="/bazaars">
          <Search />
          {t('notFound.find')}
          <ArrowRight />
        </Link>
      </Button>
    </ErrorState>
  );
}
