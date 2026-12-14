"use client";
import { useTranslations } from "next-intl";
import { cx } from "./cx";

export interface SkeletonProps {
  /** Number of placeholder lines. */
  lines?: number;
  className?: string;
}

/** A loading placeholder. `aria-busy` tells assistive technology the region is still loading. */
export function Skeleton({ lines = 3, className }: SkeletonProps) {
  const t = useTranslations("common");
  return (
    <div className={cx("skel", className)} aria-busy="true" data-testid="skeleton">
      <span className="sr-only">{t("loading")}</span>
      <div aria-hidden="true">
        {Array.from({ length: lines }, (_, i) => (
          <span key={i} className="skel-line" />
        ))}
      </div>
    </div>
  );
}
