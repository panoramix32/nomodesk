"use client";
// The closed bar "what happened in the matter?" and the composer it opens, on the matter page. The open state is local, so
// typing in the form re-renders neither the timeline nor the page. Closing (saved or cancelled) hands focus back to the bar.
import type { TimelineEvent } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Composer } from "@/features/composer/Composer";
import { PenIcon } from "@/features/composer/icons";

export interface ComposerBarProps {
  matterId: string;
  businessDate: string | undefined;
  onSaved: (event: TimelineEvent) => void;
}

export function ComposerBar({ matterId, businessDate, onSaved }: ComposerBarProps) {
  const t = useTranslations("composer.bar");
  const [open, setOpen] = useState(false);
  const bar = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);

  useEffect(() => {
    if (!open && restoreFocus.current) {
      restoreFocus.current = false;
      bar.current?.focus();
    }
  }, [open]);

  if (open) {
    return (
      <Composer
        matterId={matterId}
        context="matter"
        businessDate={businessDate}
        onSaved={(event) => {
          restoreFocus.current = true;
          setOpen(false);
          onSaved(event);
        }}
        onCancel={() => {
          restoreFocus.current = true;
          setOpen(false);
        }}
      />
    );
  }
  return (
    <div className="composer composer-closed">
      <button type="button" className="cbar" ref={bar} onClick={() => setOpen(true)}>
        <PenIcon />
        {t("matter")}
      </button>
    </div>
  );
}
