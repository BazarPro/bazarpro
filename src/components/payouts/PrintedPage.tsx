import { MM_PER_PT, PAGE_HEIGHT, PAGE_WIDTH } from '../../lib/labelLayout';
import type { PrintPage } from '../../lib/payoutPrints';
import { cn } from '../../lib/utils';

/** A page exactly as the PDF prints it, white in every theme like the paper. */
export function PrintedPage({
  page,
  label,
  className,
}: {
  page: PrintPage;
  label: string;
  className?: string;
}) {
  return (
    <svg
      viewBox={`0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}`}
      role="img"
      aria-label={label}
      className={cn('block w-full bg-white', className)}
      fontFamily="Helvetica, Arial, sans-serif"
    >
      {page.lines.map((line, index) => (
        <line
          key={index}
          x1={line.x1}
          y1={line.y1}
          x2={line.x2}
          y2={line.y2}
          stroke={line.cut ? '#c8c8c8' : '#787878'}
          strokeWidth={line.cut ? 0.3 : 0.25}
        />
      ))}
      {page.texts.map((text, index) => (
        <text
          key={index}
          x={text.x}
          y={text.y}
          fontSize={text.pt * MM_PER_PT}
          fontWeight={text.bold ? 700 : 400}
          textAnchor={
            text.align && { center: 'middle' as const, right: 'end' as const }[text.align]
          }
          fill="black"
        >
          {text.text}
        </text>
      ))}
    </svg>
  );
}
