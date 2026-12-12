import { Tag } from 'lucide-react';
import { MarketFlags } from '../../../../components/marketing/MarketFlags';
import '../../../../components/marketing/marketing.css';
import type { ReactNode } from 'react';

interface MarketingHeroProps {
  eyebrow: string;
  title: ReactNode;
  children: ReactNode;
  actions?: ReactNode;
}

export function MarketingTitle({ eyebrow, title }: Pick<MarketingHeroProps, 'eyebrow' | 'title'>) {
  return (
    <>
      <svg
        aria-hidden="true"
        viewBox="0 0 355 115"
        className="pointer-events-none absolute -left-4 -top-5 hidden w-[18vw] max-w-72 -rotate-6 lg:block"
      >
        <MarketFlags />
      </svg>
      <p className="marketing-enter inline-flex items-center gap-2 text-sm font-bold uppercase tracking-widest text-primary">
        <Tag className="size-4 -rotate-12" />
        {eyebrow}
      </p>
      <h1 className="marketing-enter mx-auto mt-4 max-w-3xl text-balance text-[clamp(2rem,7vw,4rem)] font-extrabold leading-[1.09] tracking-[-0.045em]">
        {title}
      </h1>
    </>
  );
}

export function MarketingHero({ eyebrow, title, children, actions }: MarketingHeroProps) {
  return (
    <section className="marketing-intro relative mb-10 overflow-hidden border-b sm:mb-14">
      <div className="mx-auto max-w-4xl px-5 py-11 text-center sm:py-16">
        <MarketingTitle eyebrow={eyebrow} title={title} />
        <div className="marketing-enter mx-auto mt-6 max-w-2xl text-balance text-base leading-relaxed text-muted-foreground sm:text-lg">
          {children}
        </div>
        {actions && (
          <div className="marketing-enter mt-7 flex flex-col justify-center gap-3 sm:flex-row [&>a]:rounded-xl motion-safe:[&>a:hover]:-translate-y-0.5">
            {actions}
          </div>
        )}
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
