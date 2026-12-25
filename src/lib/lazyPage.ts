import {
  Component,
  createElement,
  lazy,
  Suspense,
  type ComponentType,
  type ReactNode,
} from 'react';
import { toast } from 'sonner';
import i18n, { loadTeamTexts } from '../i18n';

/**
 * Pages load as their own chunks, so visitors of one public page (and search engines)
 * download only that. Signed-in users preload them all (preloadPages),
 * so a lost connection at the cash desk does not stop them from switching pages.
 */

const loaders: (() => Promise<unknown>)[] = [];

const RELOADED_KEY = 'bazarpro.chunkReload';
const RELOAD_PAUSE_MS = 10_000;
const PRELOAD_RETRY_MS = 60_000;

/** A page's code could not be loaded: the connection is gone or a new version is out. */
export class PageLoadError extends Error {
  constructor(cause: unknown) {
    super('Page could not be loaded', { cause });
    this.name = 'PageLoadError';
  }
}

/**
 * navigator.onLine also says yes on a hall Wi-Fi without internet, where a reload would
 * end on the browser's error page and lose the running app: ask the server first.
 */
export async function isServerReachable(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
  try {
    await fetch(window.location.origin, { method: 'HEAD', cache: 'no-store' });
    return true;
  } catch {
    return false;
  }
}

/**
 * A chunk that fails to load while the server answers is from an older deploy: its file
 * is gone. Loading the page again fetches the current ones, once.
 */
export async function reloadForNewDeploy(error: unknown): Promise<never> {
  if (await isServerReachable()) {
    try {
      const last = Number(sessionStorage.getItem(RELOADED_KEY) ?? 0);
      if (Date.now() - last > RELOAD_PAUSE_MS) {
        sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
        window.location.reload();
      }
    } catch {
      // No session storage: show the error instead of risking a reload loop
    }
  }
  throw new PageLoadError(error);
}

/** "Try again" after a failed page: browsers may keep a failed import until a reload. */
export async function retryPageLoad(): Promise<void> {
  if (await isServerReachable()) window.location.reload();
}

type PropsOf<T> = T extends (...args: infer A) => unknown
  ? A extends [infer P, ...unknown[]]
    ? P & object
    : object
  : object;

let preloaded = false;
let preloading = false;

/** Code a page loads when it needs it; signed-in users get it ahead like the pages. */
export function preloadLater(load: () => Promise<unknown>) {
  loaders.push(load);
  // Registered by a chunk that itself was preloaded
  if (preloading || preloaded) void load().catch(() => undefined);
}

type DialogState = { open: boolean; onOpenChange?: (open: boolean) => void };

/**
 * Around parts outside of a page: when their code cannot be loaded they stay away and a
 * message says so, instead of the whole app failing. Other errors go on to the page.
 */
class LoadBoundary extends Component<
  { onFailure?: () => void; children?: ReactNode },
  { error: unknown }
> {
  state = { error: null as unknown };

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  componentDidCatch(error: unknown) {
    if (!(error instanceof PageLoadError)) return;
    toast.error(i18n.t('loadState.failed'));
    this.props.onFailure?.();
  }

  render() {
    const { error } = this.state;
    if (error === null) return this.props.children;
    if (error instanceof PageLoadError) return null;
    throw error;
  }
}

function lazyExport<M, K extends keyof M>(load: () => Promise<M>, name: K) {
  type Props = PropsOf<M[K]>;
  preloadLater(load);
  // React.lazy keeps a failure for good: after one, the next render starts a new attempt
  const create = () =>
    lazy(() =>
      load().then(
        (module) => ({ default: module[name] as ComponentType<Props> }),
        (error: unknown) => {
          current = create();
          return reloadForNewDeploy(error);
        }
      )
    );
  let current = create();
  return function LazyPage(props: Props) {
    return createElement(current, props);
  };
}

/** The code together with the texts of the team's pages. */
function withTeamTexts<M>(load: () => Promise<M>): () => Promise<M> {
  return async () => (await Promise.all([load(), loadTeamTexts()]))[0];
}

/** A named page export as lazy component: `lazyPage(() => import('./X'), 'X')`. */
export function lazyPage<M, K extends keyof M>(load: () => Promise<M>, name: K) {
  return lazyExport<M, K>(withTeamTexts(load), name);
}

/**
 * `lazyPage` for a page visitors open: it does not wait for the texts of the team's pages,
 * so it must not use them (visitorTexts.test.ts). When the address matches `startsAt`, it
 * loads at once instead of after the first render.
 */
export function visitorPage<M, K extends keyof M>(
  load: () => Promise<M>,
  name: K,
  startsAt?: RegExp
) {
  if (startsAt && typeof window !== 'undefined' && startsAt.test(window.location.pathname)) {
    // A failure shows when the page renders and tries again
    void load().catch(() => undefined);
  }
  return lazyExport(load, name);
}

/** Part of a page that only some see: nothing is there until its code has loaded. */
export function lazyPart<M, K extends keyof M>(load: () => Promise<M>, name: K) {
  return withoutWaiting<PropsOf<M[K]>>(lazyPage(load, name));
}

/** `lazyPart` for a part that visitors see: like `visitorPage` without the team's texts. */
export function visitorPart<M, K extends keyof M>(load: () => Promise<M>, name: K) {
  return withoutWaiting<PropsOf<M[K]>>(visitorPage(load, name));
}

function withoutWaiting<Props>(component: unknown) {
  const Part = component as ComponentType<object>;
  return function LazyPart(props: Props) {
    return createElement(
      LoadBoundary,
      null,
      createElement(Suspense, { fallback: null }, createElement(Part, props as object))
    );
  };
}

/** Like `lazyPart` for a dialog: its code loads when it opens for the first time. */
export function lazyDialog<M, K extends keyof M>(load: () => Promise<M>, name: K) {
  const Dialog = lazyPage(load, name) as ComponentType<DialogState>;
  return class LazyDialog extends Component<PropsOf<M[K]> & DialogState, { opened: boolean }> {
    state = { opened: this.props.open };

    static getDerivedStateFromProps(props: DialogState, state: { opened: boolean }) {
      return props.open && !state.opened ? { opened: true } : null;
    }

    render() {
      // Once loaded it stays, so closing keeps its animation
      if (!this.state.opened) return null;
      return createElement(
        LoadBoundary,
        // Closed again, so the next click tries again
        {
          onFailure: () => {
            this.setState({ opened: false });
            this.props.onOpenChange?.(false);
          },
        },
        createElement(Suspense, { fallback: null }, createElement(Dialog, this.props))
      );
    }
  };
}

/** Loads all lazy pages in the background, until all are there. */
export function preloadPages() {
  if (preloaded || preloading) return;
  preloading = true;
  void Promise.allSettled(loaders.map((load) => load())).then((results) => {
    preloading = false;
    if (results.every((result) => result.status === 'fulfilled')) preloaded = true;
    else setTimeout(preloadPages, PRELOAD_RETRY_MS);
  });
}
