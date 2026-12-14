import type { ReactNode } from "react";

/** A keycap for keyboard hints (`/`, `Ctrl`, `Enter`). */
export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}
