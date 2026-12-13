import { Home, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Button } from './button';

/** A public link that no longer works, with a way back even on a first visit. */
export function ErrorState({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="mx-auto max-w-xl px-4 py-16">
      <div className="rounded-xl border bg-card p-6 text-center sm:p-8">
        <span className="mx-auto mb-4 flex size-12 items-center justify-center rounded-xl bg-muted text-muted-foreground">
          <Icon className="size-6" aria-hidden />
        </span>
        <h1 className="text-balance text-xl font-semibold">{title}</h1>
        {description && (
          <p className="mt-2 text-pretty text-sm text-muted-foreground">{description}</p>
        )}
        <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row sm:flex-wrap">
          {children}
          <Button asChild variant={children ? 'outline' : 'default'}>
            <Link to="/">
              <Home />
              {t('notFound.home')}
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
