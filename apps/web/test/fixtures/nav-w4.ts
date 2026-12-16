// A `next/navigation` replacement for the tests that read the address: unlike the one of route.tsx it is reactive (a
// `router.replace` or `router.push` changes what `useSearchParams` and `usePathname` return, and the screen renders again)
// and it tells a push from a replace, so a test can say that the history of the browser holds as many entries as before.
// The first address is the one the renderers (renderRouteW3Office and the others) put into `nav` before they render.
//   vi.mock("next/navigation", async () => (await import("../fixtures/nav-w4")).navigationModuleW4);
import { useSyncExternalStore } from "react";
import { nav, navigationModule } from "./route";

export const navLog = {
  /** Targets of `router.push`, in order: each one is a new entry in the history of the browser. */
  pushes: [] as string[],
  /** Targets of `router.replace`, in order: none of them adds an entry. */
  replaces: [] as string[],
};

const listeners = new Set<() => void>();
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** The address as a person reads it in the address bar: path and query. */
export function address(): string {
  const query = nav.search.toString();
  return query ? `${nav.pathname}?${query}` : nav.pathname;
}

/** Forgets the pushes and replaces of an earlier test. */
export function resetNavLog(): void {
  navLog.pushes = [];
  navLog.replaces = [];
}

function go(to: string): void {
  const target = new URL(to, "http://web.test");
  nav.pathname = target.pathname;
  nav.search = new URLSearchParams(target.search);
  listeners.forEach((listener) => listener());
}

export const navigationModuleW4 = {
  ...navigationModule,
  usePathname: () =>
    useSyncExternalStore(
      subscribe,
      () => nav.pathname,
      () => nav.pathname,
    ),
  useSearchParams: () =>
    useSyncExternalStore(
      subscribe,
      () => nav.search,
      () => nav.search,
    ),
  useRouter: () => ({
    push: (to: string) => {
      navLog.pushes.push(to);
      go(to);
    },
    replace: (to: string) => {
      navLog.replaces.push(to);
      go(to);
    },
    back: () => {},
    forward: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
};
