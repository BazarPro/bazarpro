import { useEffect, useState } from 'react';
import { getUserFacingErrorMessage } from '../../lib/errors';

/** jsPDF is large: what makes a PDF is loaded with its open window. `load` stays the same. */
export function usePrintLibrary<T>(load: () => Promise<T>, open: boolean) {
  const [state, setState] = useState<{ library?: T; error?: string }>({});
  const { library } = state;
  useEffect(() => {
    if (!open || library) return;
    let wanted = true;
    load().then(
      (library) => wanted && setState({ library }),
      (error: unknown) => wanted && setState({ error: getUserFacingErrorMessage(error) })
    );
    return () => {
      wanted = false;
    };
  }, [load, open, library]);
  return state;
}
