"use client";
// One beforeunload listener for everything that is lost when the page is left (reload, closing the tab, typing another
// address): an unsent draft, a file still on its way up. The listener is on only while something holds it, so a page
// with nothing to lose never gets a question. Following a link inside the app does not unload the page, so it is not
// asked about (the drafts survive that, see drafts.ts).

const holders = new Set<string>();
let attached = false;

function onBeforeUnload(event: BeforeUnloadEvent): void {
  // The browser shows its own wording; the standard way to ask is to cancel the event (and set the legacy value).
  event.preventDefault();
  event.returnValue = "";
}

/** `holder` keeps the guard on (hold = true) or lets go of it (hold = false). Holders are counted by id. */
export function holdUnloadGuard(holder: string, hold: boolean): void {
  if (typeof window === "undefined") return;
  if (hold) holders.add(holder);
  else holders.delete(holder);
  if (holders.size > 0 && !attached) {
    window.addEventListener("beforeunload", onBeforeUnload);
    attached = true;
  } else if (holders.size === 0 && attached) {
    window.removeEventListener("beforeunload", onBeforeUnload);
    attached = false;
  }
}

/** For tests: forgets every holder (a test that ends with a draft in a cache that is dropped never lets go of it). */
export function resetUnloadGuard(): void {
  holders.clear();
  if (typeof window !== "undefined" && attached) {
    window.removeEventListener("beforeunload", onBeforeUnload);
    attached = false;
  }
}

export function unloadGuardActive(): boolean {
  return attached;
}
