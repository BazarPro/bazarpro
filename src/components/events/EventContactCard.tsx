import { useTranslation } from 'react-i18next';
import { contactParts } from '../../lib/contactLinks';
import { cn } from '../../lib/utils';

/**
 * The contact box of the bazaar page; the wizard shows the same one in its previews
 * (#299). Addresses, numbers and links in the text can be tapped (#496). `compact` fits it into the smaller preview; without contact it shows `empty`.
 */
export function EventContactCard({
  contact,
  empty,
  compact,
  className,
}: {
  contact?: string;
  empty?: string;
  compact?: boolean;
  className?: string;
}) {
  const { t } = useTranslation('events');
  const text = contact?.trim();
  return (
    <div className={cn('bg-card rounded-xl border', compact ? 'p-4' : 'p-6', className)}>
      <h3 className={cn('font-semibold', compact ? 'mb-2 text-sm' : 'mb-4 text-lg')}>
        {t('sidebar.contact')}
      </h3>
      <p
        className={cn(
          'whitespace-pre-line break-words text-muted-foreground',
          compact ? 'text-xs' : 'text-sm',
          !text && 'italic'
        )}
      >
        {text
          ? contactParts(text).map(({ text, href }, index) =>
              href ? (
                <a
                  key={index}
                  href={href}
                  className="font-medium text-primary underline-offset-4 wrap-anywhere hover:underline"
                  {...(href.startsWith('http') && {
                    target: '_blank',
                    rel: 'noopener noreferrer nofollow',
                  })}
                >
                  {text}
                </a>
              ) : (
                text
              )
            )
          : empty}
      </p>
    </div>
  );
}
