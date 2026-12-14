"use client";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { cx } from "@/components/ui";

/**
 * The `main` landmark of a page. It is the target of the skip link, and after a client-side navigation (the path
 * changes without a page load) focus moves to it, so keyboard and screen reader users start at the new content.
 */
export function Main({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLElement>(null);
  const pathname = usePathname();
  const previous = useRef(pathname);

  useEffect(() => {
    if (previous.current === pathname) return;
    previous.current = pathname;
    ref.current?.focus({ preventScroll: true });
    window.scrollTo?.({ top: 0 });
  }, [pathname]);

  return (
    <main id="main" tabIndex={-1} ref={ref} className={cx("wrap", className)}>
      {children}
    </main>
  );
}
