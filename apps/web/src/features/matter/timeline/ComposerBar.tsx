"use client";
// The closed bar "what happened in the matter?" and the composer it opens, on the matter page. The open state is local, so
// typing in the form re-renders neither the timeline nor the page. Closing (saved or cancelled) hands focus back to the bar.
// A form left open with text in it (the page was redrawn or left) opens again, with its text, when the bar is mounted again.
import type { TimelineEvent } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Composer } from "@/features/composer/Composer";
import { useMe } from "@/lib/me";
import { draftsOf, matterDraftKey } from "@/features/composer/drafts";
import { PenIcon } from "@/features/composer/icons";

export interface ComposerBarProps {
  matterId: string;
  businessDate: string | undefined;
  /** The matter is archived: a closed bar says so instead of offering a form (an open form keeps its text, see Composer). */
  archived?: boolean;
  onSaved: (event: TimelineEvent) => void;
}

export function ComposerBar({ matterId, businessDate, archived = false, onSaved }: ComposerBarProps) {
  const t = useTranslations("composer.bar");
  const queryClient = useQueryClient();
  const person = useMe().data?.person.id;
  const [open, setOpen] = useState(() => draftsOf(queryClient).has(matterDraftKey(matterId), person));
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
  if (archived) return <p className="small muted mt-archived">{t("archived")}</p>;
  return (
    <div className="composer composer-closed">
      <button type="button" className="cbar" ref={bar} onClick={() => setOpen(true)}>
        <PenIcon />
        {t("matter")}
      </button>
    </div>
  );
}
