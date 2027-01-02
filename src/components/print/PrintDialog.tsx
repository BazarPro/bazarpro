import { ChevronLeft, ChevronRight, FileDown, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useChange } from '../../hooks/useChange';
import { getUserFacingErrorMessage } from '../../lib/errors';
import type { PreviewPage, PrintFile } from '../../lib/pdfPreview';
import { cn } from '../../lib/utils';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Notice } from '../ui/notice';
import { Skeleton } from '../ui/skeleton';
import { PdfSheet } from './PdfSheet';

interface PrintFrameProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  text?: string;
  /** What can be chosen, beside the sheet; above it on phones */
  children?: ReactNode;
  /** The sheet shown now; undefined while it is made */
  sheet?: PreviewPage;
  pages: number;
  /** The page shown, counted from 0 */
  page: number;
  onPageChange: (page: number) => void;
  /** Over the sheet, e.g. its places to tap */
  overlay?: ReactNode;
  /** Below the sheet, e.g. the paper to take */
  hint?: ReactNode;
  /** Why there is nothing to show */
  error?: string;
  /** Instead of the sheet when there is nothing to print */
  empty?: ReactNode;
  busy?: boolean;
  onDownload: () => void;
}

/** The one window for everything on paper: first the sheet as it is printed, then the PDF. */
export function PrintFrame({
  open,
  onOpenChange,
  title,
  text,
  children,
  sheet,
  pages,
  page,
  onPageChange,
  overlay,
  hint,
  error,
  empty,
  busy = false,
  onDownload,
}: PrintFrameProps) {
  const { t } = useTranslation();
  const [large, setLarge] = useState(false);
  const landscape = !!sheet && sheet.width > sheet.height;
  const preview = error ? (
    <Notice variant="destructive">{error}</Notice>
  ) : (
    empty || (
      <div className="space-y-2">
        <div
          // Enlarged it scrolls: by touch, the wheel and the keyboard
          tabIndex={large ? 0 : undefined}
          className="overflow-auto overscroll-contain rounded-xl border bg-muted p-3 outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:p-2"
          data-testid="print-preview"
        >
          <div
            className={cn(
              'relative mx-auto shadow-sm',
              landscape ? 'aspect-[297/210]' : 'aspect-[210/297]',
              large
                ? 'w-[250%] sm:w-[170%]'
                : landscape
                  ? 'w-full'
                  : // The whole sheet fits on the screen beside the title and the buttons
                    'w-full sm:w-[min(100%,calc((100dvh-20rem)*210/297))]'
            )}
          >
            {sheet ? (
              <>
                <PdfSheet page={sheet} label={t('print.page', { page: page + 1, pages })} />
                {overlay}
              </>
            ) : (
              <Skeleton className="absolute inset-0 rounded-none" />
            )}
          </div>
        </div>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            {pages > 1 && (
              <>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label={t('print.previous')}
                  disabled={page === 0}
                  onClick={() => onPageChange(page - 1)}
                >
                  <ChevronLeft />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label={t('print.next')}
                  disabled={page >= pages - 1}
                  onClick={() => onPageChange(page + 1)}
                >
                  <ChevronRight />
                </Button>
              </>
            )}
            <p
              className="whitespace-nowrap px-1 text-sm tabular-nums text-muted-foreground sm:px-2"
              aria-live="polite"
            >
              {pages > 0 && t('print.page', { page: page + 1, pages })}
            </p>
          </div>
          <Button variant="ghost" aria-pressed={large} onClick={() => setLarge(!large)}>
            {large ? <ZoomOut /> : <ZoomIn />}
            {t(large ? 'print.smaller' : 'print.larger')}
          </Button>
        </div>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
    )
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={children ? 'sm:max-w-4xl' : 'sm:max-w-2xl'}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {/* Always there for screen readers, which read it with the title */}
          <DialogDescription className={text ? undefined : 'sr-only'}>
            {text ?? t('print.text')}
          </DialogDescription>
        </DialogHeader>
        {children ? (
          // minmax(0): long titles of bazaars must not widen the window beyond the screen
          <div className="grid grid-cols-[minmax(0,1fr)] gap-5 md:grid-cols-[minmax(0,19rem)_minmax(0,1fr)] md:gap-6">
            <div className="min-w-0 space-y-4">{children}</div>
            <div className="min-w-0">{preview}</div>
          </div>
        ) : (
          preview
        )}
        {/* Stays in view while the sheet scrolls by below */}
        <DialogFooter className="sticky -bottom-5 z-10 -mx-5 -mb-5 border-t bg-card px-5 py-3 sm:-bottom-6 sm:-mx-6 sm:-mb-6 sm:px-6">
          <Button variant="outline" className="max-sm:hidden" onClick={() => onOpenChange(false)}>
            {t('actions.cancel')}
          </Button>
          <Button loading={busy} disabled={busy || !sheet || !!empty} onClick={onDownload}>
            {!busy && <FileDown />} {t('print.download')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A print whose PDF is made as a whole; the library for it is loaded only for that. */
export interface Print {
  title: string;
  text?: string;
  hint?: string;
  load: () => Promise<PrintFile>;
}

/** Shows a print and downloads exactly what it shows. */
export function PrintDialog({ print, onClose }: { print: Print | null; onClose: () => void }) {
  const { run, busy } = useChange();
  const [made, setMade] = useState<{
    of: Print;
    file?: PrintFile;
    previewPage?: (doc: PrintFile['doc'], number: number) => PreviewPage;
    error?: string;
  }>();
  const [page, setPage] = useState(0);

  useEffect(() => {
    if (!print) return;
    let wanted = true;
    setPage(0);
    Promise.all([print.load(), import('../../lib/pdfPreview')]).then(
      ([file, { previewPage }]) => wanted && setMade({ of: print, file, previewPage }),
      (error: unknown) => wanted && setMade({ of: print, error: getUserFacingErrorMessage(error) })
    );
    return () => {
      wanted = false;
    };
  }, [print]);

  const { file, previewPage, error } = (made?.of === print && made) || {};
  const sheet = useMemo(() => file && previewPage?.(file.doc, page + 1), [file, previewPage, page]);

  if (!print) return null;
  return (
    <PrintFrame
      open
      onOpenChange={(open) => !open && onClose()}
      title={print.title}
      text={print.text}
      hint={print.hint}
      sheet={sheet}
      pages={file?.doc.getNumberOfPages() ?? 0}
      page={page}
      onPageChange={setPage}
      error={error}
      busy={busy}
      onDownload={() =>
        file &&
        void run(async () => {
          const { savePdf } = await import('../../lib/saveFile');
          await savePdf(file.doc, file.name);
          onClose();
        })
      }
    />
  );
}
