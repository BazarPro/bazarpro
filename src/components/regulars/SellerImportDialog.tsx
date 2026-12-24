import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { api } from '../../lib/api/functions';
import { useMutation } from '../../lib/api/react';
import type { Id } from '../../lib/api/types';
import type { CsvTable } from '../../lib/csvImport';
import { getUserFacingErrorMessage } from '../../lib/errors';
import {
  buildSellerRows,
  guessSellerTargets,
  MAX_LISTED_SELLERS,
  repeatedNumbers,
  SELLER_TARGETS,
  type SellerTarget,
  withoutNumbers,
} from '../../lib/sellerImport';
import { OldExcelError, readTableFile } from '../../lib/tableFile';
import type { FeeGroup } from '../../shared/feeGroups';
import { ColumnMapping } from '../import/ColumnMapping';
import { ImportProblems } from '../import/ImportProblems';
import { TableFileButton } from '../import/TableFileButton';
import { SellerNumberBadge } from '../sellers/SellerNumberBadge';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Label } from '../ui/label';
import { Switch } from '../ui/switch';
import { addedText } from './addedText';

/** People in the preview */
const MAX_PREVIEW = 50;

/**
 * The sellers of another program or a spreadsheet become the list of regulars. The columns
 * are recognized by their names; only when something is missing they open to be set by hand.
 */
export function SellerImportDialog({
  eventId,
  feeGroups,
  numbered,
  open,
  onOpenChange,
}: {
  eventId: Id<'events'>;
  feeGroups: Pick<FeeGroup, 'id' | 'label'>[];
  /** The labels show the seller number: only then the numbers of the list matter */
  numbered: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('organizer');
  const importPeople = useMutation(api.invitationLists.importPeople);
  const [table, setTable] = useState<CsvTable | null>(null);
  const [targets, setTargets] = useState<SellerTarget[]>([]);
  const [showColumns, setShowColumns] = useState(false);
  const [numbersLeftOut, setNumbersLeftOut] = useState(false);
  const [withoutEmail, setWithoutEmail] = useState(true);
  const [fileName, setFileName] = useState('');
  const [readError, setReadError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const reset = () => {
    setTable(null);
    setTargets([]);
    setShowColumns(false);
    setFileName('');
    setReadError(null);
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    reset();
    setFileName(file.name);
    try {
      const parsed = await readTableFile(file);
      if (parsed.rows.length === 0) {
        setReadError(t('regulars.import.noRows'));
        return;
      }
      const guessed = guessSellerTargets(parsed.header, feeGroups.length > 0);
      setTable(parsed);
      setTargets(numbered ? guessed : withoutNumbers(guessed));
      setNumbersLeftOut(!numbered && guessed.includes('number'));
      setShowColumns(!guessed.includes('email'));
    } catch (error) {
      setReadError(
        t(error instanceof OldExcelError ? 'walkIn.import.oldExcel' : 'walkIn.import.readFailed')
      );
    }
  };

  const rows = useMemo(
    () => (table ? buildSellerRows(table, targets, feeGroups) : []),
    [table, targets, feeGroups]
  );
  const everyone = rows.flatMap((row) => (row.person ? [row.person] : []));
  const noEmail = everyone.filter((person) => !person.email).length;
  const people = withoutEmail ? everyone : everyone.filter((person) => person.email);
  const repeated = repeatedNumbers(people);
  const tooMany = people.length > MAX_LISTED_SELLERS;
  const groupNames = new Map(feeGroups.map((group) => [group.id, group.label]));

  const setTarget = (column: number, target: SellerTarget) =>
    setTargets((current) =>
      current.map((old, i) =>
        i === column ? target : old === target && target !== 'ignore' ? 'ignore' : old
      )
    );

  const submit = async () => {
    setImporting(true);
    try {
      const added = await importPeople({ eventId, people, createWithoutEmail: withoutEmail });
      const { title, description } = addedText(t, added);
      toast.success(title, { description });
      onOpenChange(false);
      reset();
    } catch (error) {
      toast.error(t('regulars.import.failed'), { description: getUserFacingErrorMessage(error) });
    } finally {
      setImporting(false);
    }
  };

  const recognized = targets.flatMap((target) =>
    target === 'ignore' ? [] : [t(`regulars.import.targets.${target}`)]
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      {/* A column instead of the grid: only so the footer can stay in view while scrolling */}
      <DialogContent className="flex flex-col sm:max-w-2xl *:shrink-0">
        <DialogHeader>
          <DialogTitle>{t('regulars.import.title')}</DialogTitle>
          <DialogDescription>
            {t(numbered ? 'regulars.import.textNumbered' : 'regulars.import.text')}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <Label htmlFor="seller-import-file">{t('regulars.import.file')}</Label>
          <TableFileButton
            id="seller-import-file"
            fileName={fileName}
            onFile={(file) => void onFile(file)}
          />
          {readError ? (
            <p role="alert" className="text-sm text-destructive">
              {readError}
            </p>
          ) : (
            !table && (
              <p className="text-sm text-muted-foreground">
                {t(numbered ? 'regulars.import.fileHintNumbered' : 'regulars.import.fileHint')}
              </p>
            )
          )}
        </div>

        {table && (
          <>
            <section className="space-y-2">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-sm font-medium">{t('walkIn.import.columns')}</h3>
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="h-auto p-0"
                  aria-expanded={showColumns}
                  onClick={() => setShowColumns(!showColumns)}
                >
                  {t(showColumns ? 'regulars.import.columnsDone' : 'regulars.import.columnsEdit')}
                </Button>
              </div>
              {showColumns ? (
                <ColumnMapping
                  table={table}
                  targets={targets}
                  options={SELLER_TARGETS.filter(
                    (target) =>
                      (target !== 'feeGroup' || feeGroups.length > 0) &&
                      (target !== 'number' || numbered)
                  ).map((value) => ({ value, label: t(`regulars.import.targets.${value}`) }))}
                  onChange={setTarget}
                />
              ) : (
                <p className="text-sm text-muted-foreground">
                  {t('regulars.import.recognized', { columns: recognized.join(', ') })}
                </p>
              )}
              {numbersLeftOut && (
                <p className="text-sm text-muted-foreground">
                  {t('regulars.import.numbersLeftOut')}
                </p>
              )}
            </section>

            <section className="space-y-3">
              <h3 className="text-sm font-medium">
                {t('regulars.import.ready', { count: people.length })}
              </h3>
              {noEmail > 0 && (
                <Label
                  htmlFor="seller-import-without-email"
                  className="flex cursor-pointer items-center gap-3 rounded-lg border p-3 font-normal"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium leading-snug">
                      {t('regulars.import.noEmail', { count: noEmail })}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {t('regulars.import.noEmailHint')}
                    </span>
                  </span>
                  <Switch
                    id="seller-import-without-email"
                    checked={withoutEmail}
                    onCheckedChange={(checked) => setWithoutEmail(!!checked)}
                  />
                </Label>
              )}
              {repeated > 0 && (
                <p className="text-sm text-muted-foreground">
                  {t('regulars.import.repeated', { count: repeated })}
                </p>
              )}
              <ImportProblems
                problems={rows.flatMap((row) =>
                  row.problem
                    ? [
                        {
                          line: row.line,
                          text: t(
                            `regulars.import.problems.${row.problem.code}`,
                            row.problem as Record<string, unknown>
                          ) as string,
                        },
                      ]
                    : []
                )}
              />
              {tooMany && (
                <p role="alert" className="text-sm text-destructive">
                  {t('regulars.import.tooMany', { max: MAX_LISTED_SELLERS })}
                </p>
              )}
              {people.length > 0 && (
                <ul
                  aria-label={t('walkIn.import.preview')}
                  className="max-h-60 divide-y overflow-y-auto rounded-md border text-sm"
                >
                  {people.slice(0, MAX_PREVIEW).map((person, index) => (
                    <li key={index} className="flex items-center gap-3 px-3 py-2">
                      {numbered && (
                        <span className="w-14 shrink-0">
                          <SellerNumberBadge number={person.number} />
                        </span>
                      )}
                      <span className="min-w-0 flex-1 sm:flex sm:gap-3">
                        <span className="block truncate sm:flex-1">
                          {[person.firstName, person.lastName].filter(Boolean).join(' ') || '–'}
                        </span>
                        <span className="block truncate text-muted-foreground sm:flex-1">
                          {person.email ?? t('walkIn.badge')}
                        </span>
                      </span>
                      {person.feeGroupId && (
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {groupNames.get(person.feeGroupId)}
                        </span>
                      )}
                    </li>
                  ))}
                  {people.length > MAX_PREVIEW && (
                    <li className="px-3 py-2 text-muted-foreground">
                      {t('regulars.import.more', { count: people.length - MAX_PREVIEW })}
                    </li>
                  )}
                </ul>
              )}
            </section>
          </>
        )}

        <DialogFooter className="sticky -bottom-5 -mx-5 -mb-5 items-center gap-3 rounded-b-2xl border-t bg-card px-5 py-4 sm:-bottom-6 sm:-mx-6 sm:-mb-6 sm:justify-between sm:px-6">
          <p className="text-xs text-muted-foreground">{t('regulars.nothingSent')}</p>
          <Button
            className="max-sm:w-full"
            loading={importing}
            disabled={!table || people.length === 0 || tooMany || importing}
            onClick={() => void submit()}
          >
            {people.length > 0
              ? t('regulars.import.submit', { count: people.length })
              : t('regulars.import.submitNone')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
