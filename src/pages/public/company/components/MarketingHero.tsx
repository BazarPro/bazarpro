import { Tag } from 'lucide-react';
import '../../../../components/marketing/marketing.css';
import type { ReactNode } from 'react';

interface MarketingHeroProps {
  eyebrow: string;
  title: ReactNode;
  children: ReactNode;
  actions?: ReactNode;
  aside?: ReactNode;
}

export function MarketingHero({ eyebrow, title, children, actions, aside }: MarketingHeroProps) {
  return (
    <section className="marketing-intro">
      <div
        className={
          aside
            ? 'mx-auto grid max-w-6xl items-center gap-8 px-5 py-9 sm:px-8 sm:py-12 lg:grid-cols-[1fr_1.04fr] xl:px-4'
            : 'mx-auto max-w-4xl px-5 pt-9 pb-6 sm:pt-12 sm:pb-8'
        }
      >
        <div className={aside ? 'min-w-0 text-center lg:text-left' : 'text-center'}>
          <p className="marketing-enter inline-flex items-center gap-2 text-sm font-bold uppercase tracking-widest text-primary">
            <Tag className="size-4 -rotate-12" />
            {eyebrow}
          </p>
          <h1 className="marketing-enter mt-4 text-balance text-[clamp(2rem,8vw,3.75rem)] font-extrabold leading-[1.09] tracking-[-0.05em] [overflow-wrap:anywhere]">
            {title}
          </h1>
          <div className="marketing-enter mx-auto mt-5 max-w-2xl text-pretty text-base leading-relaxed text-muted-foreground sm:text-lg">
            {children}
          </div>
          {actions && (
            <div className="marketing-enter mt-6 flex flex-wrap justify-center gap-3 lg:justify-start">
              {actions}
            </div>
          )}
        </div>
        {aside && <div className="marketing-enter mx-auto w-full min-w-0 max-w-xl">{aside}</div>}
      </div>
    </section>
  );
}

interface SectionHeadingProps {
  eyebrow?: string;
  title: ReactNode;
  children?: ReactNode;
}

export function SectionHeading({ eyebrow, title, children }: SectionHeadingProps) {
  return (
    <div className="marketing-reveal mx-auto mb-8 max-w-2xl space-y-3 text-center sm:mb-12">
      {eyebrow && (
        <p className="text-sm font-semibold uppercase tracking-wider text-primary">{eyebrow}</p>
      )}
      <h2 className="text-balance text-3xl font-bold tracking-tight sm:text-4xl">{title}</h2>
      {children && <p className="text-pretty text-lg text-muted-foreground">{children}</p>}
    </div>
  );
}
