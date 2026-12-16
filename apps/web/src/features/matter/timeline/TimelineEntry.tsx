"use client";
import type { TimelineEvent } from "@nomodesk/shared";
import { dayOfWeek, formatDateShort, formatMinutes, formatTime } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { useQueryClient } from "@tanstack/react-query";
import { memo, useEffect, useRef, useState } from "react";
import { Button, WhoBadge } from "@/components/ui";
import { draftsOf, editDraftKey } from "@/features/composer/drafts";
import { EntryUploads } from "@/features/composer/EntryUploads";
import { formatFileSize } from "@/features/composer/form";
import { ClipIcon } from "@/features/composer/icons";
import { api } from "@/lib/api";
import { useMe } from "@/lib/me";
import { ExternalLink } from "../ExternalLink";
import { ClockIcon, LinkIcon } from "../icons";
import { DeleteEntryDialog } from "./DeleteEntryDialog";
import { EntryEditForm } from "./EntryEditForm";
import "./timeline.css";

export interface TimelineEntryProps {
  event: TimelineEvent;
  /** The entry was deleted (the timeline refreshes by itself; this is for moving focus). */
  onDeleted?: () => void;
  /** An edit of the entry found it gone (its changes were dropped): the timeline says so. */
  onEditGone?: () => void;
}

/**
 * One entry: date, weekday and time range on the left; kind, note, author, time, links and files on the right. Its author
 * and an administrator can correct or delete it; nobody else is offered either.
 */
export const TimelineEntry = memo(function TimelineEntry({ event, onDeleted, onEditGone }: TimelineEntryProps) {
  const t = useTranslations("timeline");
  const c = useTranslations("composer");
  const common = useTranslations("common");
  const me = useMe();
  const queryClient = useQueryClient();
  // An edit form left open with changes (the page was redrawn or left) opens again with them.
  const [editing, setEditing] = useState(() => draftsOf(queryClient).has(editDraftKey(event.id), me.data?.person.id));
  const [deleting, setDeleting] = useState(false);
  const controls = useRef<HTMLDivElement>(null);
  const wasEditing = useRef(editing);
  const external = event.authorKind === "external";
  const range =
    event.startTime && event.endTime
      ? t("timeRange", { from: formatTime(event.startTime), to: formatTime(event.endTime) })
      : null;
  const weekday = String(dayOfWeek(event.occurredOn)) as "0" | "1" | "2" | "3" | "4" | "5" | "6";
  const person = me.data?.person;
  const canChange = person !== undefined && (person.isAdmin || person.id === event.authorPersonId);
  const which = { date: formatDateShort(event.occurredOn), kind: t(`kind.${event.kind}`) };

  // Closing the form hands focus back to the control that opened it.
  useEffect(() => {
    if (wasEditing.current && !editing) controls.current?.querySelector<HTMLElement>("[data-entry-edit]")?.focus();
    wasEditing.current = editing;
  }, [editing]);

  return (
    <article className={editing ? "mt-entry mt-entry-editing" : "mt-entry"}>
      <div className="mt-date">
        <time dateTime={event.occurredOn}>
          <b>{formatDateShort(event.occurredOn)}</b>
        </time>
        <span>{t(`weekday.${weekday}`)}</span>
        {range ? <span className="mt-range">{range}</span> : null}
      </div>
      <div className="mt-entrybody">
        {editing ? (
          <EntryEditForm
            event={event}
            onDone={() => setEditing(false)}
            {...(onEditGone ? { onGone: onEditGone } : {})}
          />
        ) : (
          <>
            <div className="mt-kind">{t(`kind.${event.kind}`)}</div>
            <p className="mt-txt">{event.note}</p>
            <div className="mt-meta">
              <WhoBadge initials={event.authorInitials} name={event.authorName} external={external} />
              <span className="mt-wrap">
                {event.authorName}
                {external ? ` · ${common("externalPerson")}` : ""}
              </span>
              {event.minutes > 0 ? (
                <span className="num mt-time">
                  <ClockIcon />
                  {t("minutesLine", {
                    minutes: formatMinutes(event.minutes),
                    billing: t(event.billable ? "billable" : "nonBillable"),
                  })}
                </span>
              ) : null}
              {event.links.map((link) => (
                <ExternalLink key={link.id} href={link.url} className="mt-file">
                  <LinkIcon />
                  <span>{link.label ?? t("linkFallback")}</span>
                </ExternalLink>
              ))}
              {event.attachments.map((file) => (
                <ExternalLink key={file.id} href={api.attachmentDownloadUrl(file.id)} className="mt-file">
                  <ClipIcon />
                  <span>
                    {file.fileName} <span className="mt-size">({formatFileSize(file.sizeBytes)})</span>
                  </span>
                </ExternalLink>
              ))}
            </div>
            <EntryUploads eventId={event.id} />
            {canChange ? (
              <div className="mt-ctl" ref={controls}>
                <Button
                  data-entry-edit=""
                  variant="link"
                  size="sm"
                  aria-label={c("entry.editLabel", which)}
                  onClick={() => setEditing(true)}
                >
                  {c("entry.edit")}
                </Button>
                <Button
                  variant="link"
                  size="sm"
                  aria-label={c("entry.deleteLabel", which)}
                  onClick={() => setDeleting(true)}
                >
                  {c("entry.delete")}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </div>
      {deleting ? (
        <DeleteEntryDialog
          event={event}
          open
          onClose={() => setDeleting(false)}
          onDeleted={() => {
            setDeleting(false);
            onDeleted?.();
          }}
        />
      ) : null}
    </article>
  );
});
