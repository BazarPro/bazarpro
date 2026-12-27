import { BackButton } from './BackButton';
import { Breadcrumbs, type Crumb } from './Breadcrumbs';

/** Arrow back and the way to this page in one line, for pages without a `PageHeader`. */
export function BackTrail({ trail, current }: { trail: Crumb[]; current: string }) {
  return (
    <div className="flex min-w-0 items-center gap-1">
      <BackButton arrowOnly fallbackPath={trail.at(-1)?.to} />
      <Breadcrumbs trail={trail} current={current} className="min-w-0" />
    </div>
  );
}
