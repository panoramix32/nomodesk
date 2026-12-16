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
  /**
   * Names the table roles explicitly (table, rowgroup). For a table whose stylesheet changes the display of its rows (a stacked
   * layout on a phone), because a browser may then drop the table semantics of the elements it re-displays.
   */
  explicitRoles?: boolean;
}

/**
 * A ruled table for figures (hours, invoices, payments). It scrolls inside its own wrapper, so a wide table never makes
 * the page scroll sideways. Pass `<tr>` rows as children; use `className="r"` on numeric cells.
 */
export function Ledger({ caption, showCaption = false, head, foot, children, className, explicitRoles = false }: LedgerProps) {
  const rowgroup = explicitRoles ? { role: "rowgroup" } : {};
  return (
    <div className="tw">
      <table className={cx("ledger", className)} {...(explicitRoles ? { role: "table" } : {})}>
        <caption className={showCaption ? undefined : "sr-only"}>{caption}</caption>
        {head ? <thead {...rowgroup}>{head}</thead> : null}
        <tbody {...rowgroup}>{children}</tbody>
        {foot ? <tfoot {...rowgroup}>{foot}</tfoot> : null}
      </table>
    </div>
  );
}
