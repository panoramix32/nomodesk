"use client";
// A textarea that takes the id, description and invalid state of the surrounding Field (the shared TextInput and Select do
// the same for their controls) and grows with its text, so a long title or note is never hidden behind a scroll area.
import type { TextareaHTMLAttributes } from "react";
import { cx, useFieldControl } from "@/components/ui";
import { AutoTextarea } from "@/features/matter/steps/AutoTextarea";

export function FieldTextarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const control = useFieldControl({ describedBy: rest["aria-describedby"] });
  return (
    <AutoTextarea
      className={cx("input tp-text", className)}
      {...rest}
      {...(control.id ? { id: control.id } : {})}
      {...(control["aria-describedby"] ? { "aria-describedby": control["aria-describedby"] } : {})}
      {...(control["aria-invalid"] ? { "aria-invalid": true } : {})}
    />
  );
}
