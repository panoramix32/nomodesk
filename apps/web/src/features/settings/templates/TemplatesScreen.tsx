"use client";
// Index (S-WEB-16b), templates. Everybody reads the cards; administrators also add, edit, mark reviewed and archive. The role
// comes from GET /me: while it is pending (or failed) nothing admin-only is drawn, and the toolbar line keeps its height so
// nothing moves when the role arrives. The API decides every write regardless of what the page shows.
import type { Template } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { useMemo, useRef, useState } from "react";
import { Button, EmptyState, Notice, QueryBoundary } from "@/components/ui";
import { useCategories, useTemplates } from "@/features/new-matter/queries";
import { usePeopleList } from "@/lib/people";
import { useIsAdmin } from "../shell/useIsAdmin";
import { ArchiveDialog } from "./ArchiveDialog";
import { orderTemplates } from "./groups";
import { TemplateCard } from "./TemplateCard";
import { TemplateEditor } from "./TemplateEditor";
import "./templates.css";

type Mode = { kind: "new" } | { kind: "edit"; template: Template } | null;

export function TemplatesScreen() {
  const t = useTranslations("settingsTemplates");
  const admin = useIsAdmin();
  const templates = useTemplates();
  const categories = useCategories();
  const people = usePeopleList();
  const [mode, setMode] = useState<Mode>(null);
  const [archiving, setArchiving] = useState<Template | null>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const region = useRef<HTMLDivElement>(null);
  const canEdit = admin === true;

  const categoryList = useMemo(() => categories.data?.categories ?? [], [categories.data]);
  const categoryName = (id: string): string | null => categoryList.find((category) => category.id === id)?.name ?? null;
  const ordered = useMemo(() => orderTemplates(templates.data?.templates ?? [], categoryList), [templates.data, categoryList]);

  const peopleById = useMemo(() => new Map((people.data ?? []).map((person) => [person.id, person.fullName])), [people.data]);
  const personName = (id: string) => peopleById.get(id);
  const owners = useMemo(
    () => (people.data ?? []).filter((person) => person.kind === "user").map((person) => ({ id: person.id, name: person.fullName })),
    [people.data],
  );

  const editing = mode?.kind === "edit" ? mode.template.id : null;
  // The template as the list holds it now; undefined once it is gone from the list (archived by a colleague).
  const live = mode?.kind === "edit" ? (templates.data ? templates.data.templates.find((entry) => entry.id === mode.template.id) : mode.template) : undefined;

  function closeEditor(focusId: string | null) {
    setMode(null);
    setTimeout(() => {
      const target = focusId
        ? document.querySelector<HTMLElement>(`[data-edit-for='${focusId}']`)
        : null;
      (target ?? toolbar.current?.querySelector<HTMLElement>("button"))?.focus();
    }, 0);
  }

  return (
    <section className="tp-screen">
      <p className="serif tp-intro">{t("intro")}</p>
      <div ref={toolbar} className="tp-toolbar">
        {canEdit ? (
          <Button onClick={() => setMode({ kind: "new" })} aria-expanded={mode?.kind === "new"} disabled={mode !== null}>
            {t("new")}
          </Button>
        ) : null}
        {admin === false ? <p className="small muted">{t("readOnly")}</p> : null}
      </div>

      {canEdit && mode?.kind === "new" ? (
        <TemplateEditor
          key="new"
          template={null}
          live={undefined}
          categories={categoryList}
          owners={owners}
          peopleFailed={people.isError}
          onRetryPeople={() => void people.refetch()}
          onClose={() => closeEditor(null)}
        />
      ) : null}
      {canEdit && mode?.kind === "edit" ? (
        <TemplateEditor
          key={mode.template.id}
          template={mode.template}
          live={live}
          categories={categoryList}
          owners={owners}
          peopleFailed={people.isError}
          onRetryPeople={() => void people.refetch()}
          onClose={() => closeEditor(mode.template.id)}
        />
      ) : null}

      {ordered.some((template) => template.reviewedAt === null) ? <Notice small>{t("unreviewedNotice")}</Notice> : null}

      <div ref={region} tabIndex={-1} className="tp-region">
        <QueryBoundary
          query={templates}
          empty={(data) => data.templates.length === 0}
          emptyState={<EmptyState>{canEdit ? t("emptyAdmin") : t("empty")}</EmptyState>}
        >
          {() => (
            <div className="tp-cards">
              {ordered.map((template) => (
                <TemplateCard
                  key={template.id}
                  template={template}
                  categoryName={categoryName(template.categoryId)}
                  personName={personName}
                  peopleFailed={people.isError}
                  canEdit={canEdit}
                  editing={editing === template.id}
                  editorOpen={mode !== null}
                  onEdit={() => setMode({ kind: "edit", template })}
                  onArchive={() => setArchiving(template)}
                />
              ))}
            </div>
          )}
        </QueryBoundary>
      </div>

      {canEdit && archiving ? (
        <ArchiveDialog
          template={archiving}
          onClose={() => setArchiving(null)}
          onArchived={() => {
            setArchiving(null);
            // The archived card is gone and so is the control that opened the dialog: focus goes to the list.
            setTimeout(() => region.current?.focus(), 0);
          }}
        />
      ) : null}
    </section>
  );
}
