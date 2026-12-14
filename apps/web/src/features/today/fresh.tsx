"use client";
// The timeline entry made by the last one-click time of this visit: the log panel highlights it. The provider belongs to
// the Σήμερα screen; outside it (a step row on another screen) marking is a no-op.
import { createContext, useContext } from "react";

export interface FreshEntry {
  freshEventId: string | null;
  markFresh: (eventId: string) => void;
}

const NONE: FreshEntry = { freshEventId: null, markFresh() {} };

export const FreshEntryContext = createContext<FreshEntry>(NONE);

export function useFreshEntry(): FreshEntry {
  return useContext(FreshEntryContext);
}
