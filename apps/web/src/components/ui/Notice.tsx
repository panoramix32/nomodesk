import type { ReactNode } from "react";
import { cx } from "./cx";

export interface NoticeProps {
  children: ReactNode;
  small?: boolean;
  /** `status` (polite) for information, `alert` for something that needs attention now. Omit for static text. */
  role?: "status" | "alert";
  className?: string;
}

/** An ochre-bordered note on the page (demo marker, "step removed", warnings). */
export function Notice({ children, small = false, role, className }: NoticeProps) {
  return (
    <div role={role} className={cx("notice", small && "notice-sm", className)}>
      {children}
    </div>
  );
}
