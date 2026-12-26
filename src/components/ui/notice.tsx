import { AlertTriangle, CheckCircle2, CircleAlert, Info, X, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/utils';
import { Alert } from './alert';
import { Button } from './button';

type Variant = 'default' | 'warning' | 'destructive' | 'success';

const ICONS: Record<Variant, LucideIcon> = {
  default: Info,
  warning: AlertTriangle,
  destructive: CircleAlert,
  success: CheckCircle2,
};

/**
 * The one box for every notice in the app: an icon, what is the matter and, if there is
 * something to do about it, its buttons. Blue informs, amber warns, red is an error, green
 * is done. An explanation of a field belongs behind its (i) instead (InfoTip).
 */
export function Notice({
  variant = 'default',
  icon: Icon = ICONS[variant],
  title,
  children,
  action,
  onDismiss,
  className,
  ...props
}: {
  variant?: Variant;
  /** Instead of the usual icon of the variant */
  icon?: LucideIcon;
  /** The fact, in bold */
  title?: ReactNode;
  children?: ReactNode;
  /** Buttons on the right, below on phones */
  action?: ReactNode;
  /** Shows an × that closes it, where the notice only informs and takes room (useDismissed) */
  onDismiss?: () => void;
  className?: string;
} & Omit<React.HTMLAttributes<HTMLDivElement>, 'title'>) {
  return (
    <Alert
      // Only an error interrupts a screen reader
      role={variant === 'destructive' ? 'alert' : 'note'}
      variant={variant}
      className={cn(onDismiss && 'pr-12', className)}
      {...props}
    >
      <Icon aria-hidden />
      <div className="col-start-2 flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1 space-y-0.5 leading-normal">
          {title && <div className="font-medium">{title}</div>}
          {children && (
            <div className={cn(title && variant === 'default' && 'text-muted-foreground')}>
              {children}
            </div>
          )}
        </div>
        {action && <div className="flex shrink-0 flex-wrap gap-2 text-foreground">{action}</div>}
      </div>
      {onDismiss && <DismissButton className="absolute right-1.5 top-1.5" onClick={onDismiss} />}
    </Alert>
  );
}

export function DismissButton({ className, onClick }: { className?: string; onClick: () => void }) {
  const { t } = useTranslation();
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={cn('size-8 shrink-0 text-current', className)}
      aria-label={t('dismissNotice')}
      title={t('dismissNotice')}
      onClick={onClick}
    >
      <X className="size-4" />
    </Button>
  );
}
