import { FileUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { TABLE_FILES } from '../../lib/tableFile';
import { Button } from '../ui/button';

/** Picks the file of an import. A button like the other uploads; the browser's own field speaks its language. */
export function TableFileButton({
  id,
  fileName,
  onFile,
}: {
  id: string;
  fileName: string;
  onFile: (file: File | undefined) => void;
}) {
  const { t } = useTranslation('organizer');
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Button variant="outline" asChild>
        <label className="cursor-pointer">
          <FileUp className="size-4" />
          {t(fileName ? 'walkIn.import.otherFile' : 'walkIn.import.chooseFile')}
          <input
            id={id}
            type="file"
            accept={TABLE_FILES}
            className="sr-only"
            onChange={(e) => {
              onFile(e.target.files?.[0]);
              // The same file again after a fix in Excel
              e.target.value = '';
            }}
          />
        </label>
      </Button>
      {fileName && <span className="truncate text-sm text-muted-foreground">{fileName}</span>}
    </div>
  );
}
