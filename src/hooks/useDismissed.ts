import { useState } from 'react';

const storageKey = (key: string) => `bazarpro.dismissed.${key}`;

function isStored(key: string): boolean {
  try {
    return sessionStorage.getItem(storageKey(key)) !== null;
  } catch {
    return false;
  }
}

/**
 * Whether someone closed this notice, and how to close it. It stays away over a reload and
 * other pages; a new start of the app shows it again.
 */
export function useDismissed(key: string): [dismissed: boolean, dismiss: () => void] {
  const [closed, setClosed] = useState<string>();
  const dismiss = () => {
    setClosed(key);
    try {
      sessionStorage.setItem(storageKey(key), '1');
    } catch {
      // Without storage it is closed until the page is left
    }
  };
  return [closed === key || isStored(key), dismiss];
}
