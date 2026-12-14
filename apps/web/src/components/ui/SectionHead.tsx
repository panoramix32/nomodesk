import type { ReactNode } from "react";
import { cx } from "./cx";

export interface SectionHeadProps {
  children: ReactNode;
  /** Number of items in the section, shown after the title. */
  count?: number;
  /** Heading level; the page title is the h1, sections are h2 by default. */
  level?: 2 | 3;
  /** Oxblood variant for overdue sections. */
  late?: boolean;
  id?: string;
  className?: string;
}

/** A section title with a hairline rule and an optional count. */
export function SectionHead({ children, count, level = 2, late = false, id, className }: SectionHeadProps) {
  const Tag = level === 2 ? "h2" : "h3";
  return (
    <Tag id={id} className={cx("sech", late && "sech-late", className)}>
      <span>{children}</span>
      {count !== undefined ? <span className="n">{count}</span> : null}
    </Tag>
  );
}
