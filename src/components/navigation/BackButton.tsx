import { ArrowLeft } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button } from '../ui/button';
import { cn } from '../../lib/utils';
import { getCurrentPath, popToPrevious, previousVisitorPage } from '../../lib/navigation-history';
import { isRolelessPath, opensForVisitors } from '../../lib/publicPaths';
import { useAuthState } from '../../lib/api/react';
import { useUserRole } from '../../context/UserRoleContext';
import { useTranslation } from 'react-i18next';
import { splitLocalePrefix } from '../../shared/localizedRoutes';

interface BackButtonProps extends Omit<React.ComponentProps<typeof Button>, 'onClick'> {
  fallbackPath?: string;
  onBack?: () => void;
  title?: string;
  /** Just the arrow, in front of the title of a page */
  arrowOnly?: boolean;
}

export function BackButton({
  fallbackPath = '/',
  onBack,
  title,
  arrowOnly = false,
  className,
  ...buttonProps
}: BackButtonProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { role } = useUserRole();
  const { isAuthenticated } = useAuthState();

  const handleBack = () => {
    if (onBack) {
      onBack();
      return;
    }
    const currentPath = getCurrentPath(location);
    const start = splitLocalePrefix(location.pathname).path === '/';
    const prev = isAuthenticated
      ? popToPrevious(currentPath, start || isRolelessPath(location.pathname) ? null : role)
      : previousVisitorPage(currentPath, opensForVisitors);
    if (prev) {
      navigate(prev);
      return;
    }
    navigate(fallbackPath);
  };

  const ariaLabel = buttonProps['aria-label'] ?? t('actions.back');

  if (arrowOnly) {
    return (
      <Button
        variant="ghost"
        size="icon"
        {...buttonProps}
        className={cn('-ml-2 shrink-0', className)}
        aria-label={ariaLabel}
        title={ariaLabel}
        onClick={handleBack}
      >
        <ArrowLeft className="size-5" />
      </Button>
    );
  }

  return (
    <Button
      {...buttonProps}
      // A ghost button lines up with the content by its text, not its invisible edge
      className={cn(buttonProps.variant === 'ghost' && '-ml-3', className)}
      aria-label={ariaLabel}
      onClick={handleBack}
    >
      <ArrowLeft className="mr-2 h-4 w-4" />
      {title ? title : t('actions.back')}
    </Button>
  );
}
