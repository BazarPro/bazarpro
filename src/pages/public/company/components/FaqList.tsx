export interface FaqEntry {
  question: string;
  answer: string;
}

/** Questions that open on click, shared by the marketing pages (schema.org: faqPage). */
export function FaqList({ entries }: { entries: FaqEntry[] }) {
  return (
    <div className="mx-auto max-w-3xl space-y-3">
      {entries.map(({ question, answer }) => (
        <details
          key={question}
          className="group rounded-xl border bg-card p-5 shadow-xs open:shadow-md sm:p-6"
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold [&::-webkit-details-marker]:hidden">
            <h3>{question}</h3>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary transition-transform group-open:rotate-45">
              +
            </span>
          </summary>
          <p className="mt-3 text-pretty leading-relaxed text-muted-foreground">{answer}</p>
        </details>
      ))}
    </div>
  );
}
