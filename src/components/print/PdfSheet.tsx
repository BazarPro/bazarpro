import type { PreviewPage } from '../../lib/pdfPreview';
import { cn } from '../../lib/utils';

/** A page exactly as it is printed, white in every theme like the paper. */
export function PdfSheet({
  page,
  label,
  className,
}: {
  page: PreviewPage;
  label: string;
  className?: string;
}) {
  return (
    <svg
      viewBox={`0 0 ${page.width} ${page.height}`}
      role="img"
      aria-label={label}
      className={cn('block w-full bg-white', className)}
      fontFamily="Helvetica, Arial, sans-serif"
    >
      {page.shapes.map((shape, index) =>
        'd' in shape ? (
          <path
            key={index}
            d={shape.d}
            fill={shape.fill ?? 'none'}
            stroke={shape.stroke}
            strokeWidth={shape.width}
          />
        ) : (
          <text
            key={index}
            x={shape.x}
            y={shape.y}
            fontSize={shape.size}
            fontWeight={shape.bold ? 700 : 400}
            fill={shape.color}
            // Several spaces in a row separate the sizes of the set-up plan
            style={{ whiteSpace: 'pre' }}
          >
            {shape.text}
          </text>
        )
      )}
    </svg>
  );
}
