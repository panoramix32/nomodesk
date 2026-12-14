import type { ReactNode } from "react";
import { cx } from "./cx";

export interface LedgerProps {
  /** Accessible title of the table. Rendered as a caption (visually hidden unless `showCaption`). */
  caption: string;
  showCaption?: boolean;
  head?: ReactNode;
  foot?: ReactNode;
  children: ReactNode;
  className?: string;
}

/**
 * A ruled table for figures (hours, invoices, payments). It scrolls inside its own wrapper, so a wide table never makes
 * the page scroll sideways. Pass `<tr>` rows as children; use `className="r"` on numeric cells.
 */
export function Ledger({ caption, showCaption = false, head, foot, children, className }: LedgerProps) {
  return (
    <div className="tw">
      <table className={cx("ledger", className)}>
        <caption className={showCaption ? undefined : "sr-only"}>{caption}</caption>
        {head ? <thead>{head}</thead> : null}
        <tbody>{children}</tbody>
        {foot ? <tfoot>{foot}</tfoot> : null}
      </table>
    </div>
  );
}
