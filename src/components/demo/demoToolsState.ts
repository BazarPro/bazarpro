import { useSyncExternalStore } from 'react';

/** Whether the demo tools are open: header button, shortcut and panel share it. */
const STORAGE_KEY = 'bazarpro.demoTools';
const listeners = new Set<() => void>();

function read(): boolean {
  try {
    return sessionStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

let open = read();

export function setDemoToolsOpen(next: boolean) {
  open = next;
  try {
    if (next) sessionStorage.setItem(STORAGE_KEY, '1');
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Private mode: open until the page is left
  }
  for (const listener of [...listeners]) listener();
}

export function toggleDemoTools() {
  setDemoToolsOpen(!open);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useDemoToolsOpen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => open,
    () => false
  );
}
