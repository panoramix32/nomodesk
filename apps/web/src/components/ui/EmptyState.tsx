import type { ReactNode } from "react";
import { cx } from "./cx";

export interface EmptyStateProps {
  /** One plain sentence saying what is missing and what the next action is. */
  children: ReactNode;
  /** The action that fills the empty state, if the user may take it. */
  action?: ReactNode;
  className?: string;
}

/** A dashed box shown when a list is legitimately empty. Never shown while loading or after an error. */
export function EmptyState({ children, action, className }: EmptyStateProps) {
  return (
    <div className={cx("emptybox", className)}>
      <p>{children}</p>
      {action ? <div>{action}</div> : null}
    </div>
  );
}
