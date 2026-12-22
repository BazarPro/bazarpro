import { createContext } from 'react';

/** Picture of the bazaar a new one is copied from: shown until another one is chosen. */
export const CopiedCoverContext = createContext<string | undefined>(undefined);
