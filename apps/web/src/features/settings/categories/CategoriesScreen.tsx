"use client";
// Index (S-WEB-16a), categories. Everybody reads the groups; administrators also add, rename and archive. The role
// comes from GET /me: while it is pending nothing admin-only is drawn, and the toolbar line keeps its height so nothing
// moves when the role arrives. The API decides every write regardless of what the page shows.
import type { Category } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { useMemo, useRef, useState } from "react";
import { Button, EmptyState, QueryBoundary, SectionHead } from "@/components/ui";
import { useCategories, useTemplates } from "@/features/new-matter/queries";
import { useIsAdmin } from "../shell/useIsAdmin";
import { AddCategoryForm } from "./AddCategoryForm";
import { ArchiveDialog } from "./ArchiveDialog";
import { groupCategories } from "./groups";
import { RenameDialog } from "./RenameDialog";
import "./categories.css";

type Dialogs = { kind: "rename"; category: Category } | { kind: "archive"; category: Category } | null;

export function CategoriesScreen() {
  const t = useTranslations("settings.categories");
  const admin = useIsAdmin();
  const query = useCategories();
  // The matter count of a row comes with the category list itself (matterCount): no register read, so the access log gets no
  // row for drawing a number. The template count beside it comes from the (unaudited) template list; a failed or pending read
  // leaves it out and the line keeps the matter count. The list and its controls never wait for it.
  const templates = useTemplates();
  const templateCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const template of templates.data?.templates ?? [])
      counts.set(template.categoryId, (counts.get(template.categoryId) ?? 0) + 1);
    return counts;
  }, [templates.data]);
  const countsKnown = templates.isSuccess;
  const [adding, setAdding] = useState(false);
  const [dialog, setDialog] = useState<Dialogs>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const region = useRef<HTMLDivElement>(null);
  const groups = useMemo(() => (query.data ? groupCategories(query.data.categories) : []), [query.data]);
  const canEdit = admin === true;

  return (
    <section className="set-cats">
      <p className="serif set-intro">{t(query.data ? (query.data.categories.length === 0 ? "introEmpty" : "intro") : "introPending")}</p>
      <div ref={toolbar} className="set-toolbar">
        {admin === true ? (
          <Button onClick={() => setAdding(true)} aria-expanded={adding}>
            {t("new")}
          </Button>
        ) : null}
        {admin === false ? <p className="small muted">{t("readOnly")}</p> : null}
      </div>
      {canEdit && adding ? (
        <AddCategoryForm
          groups={groups.map((group) => group.name)}
          onDone={() => {
            setAdding(false);
            setTimeout(() => toolbar.current?.querySelector("button")?.focus(), 0);
          }}
        />
      ) : null}
      <div ref={region} tabIndex={-1} className="set-region">
        <QueryBoundary
          query={query}
          empty={(data) => data.categories.length === 0}
          emptyState={<EmptyState>{canEdit ? t("emptyAdmin") : t("empty")}</EmptyState>}
        >
          {() => (
            <div className="set-groups">
              {groups.map((group) => (
                <div key={group.name} className="set-group">
                  <SectionHead>{group.name}</SectionHead>
                  <ul className="set-list">
                    {group.categories.map((category) => (
                      <li key={category.id} className="set-row">
                        <span className="set-name">{category.name}</span>
                        <span className="set-counts">
                          {countsKnown
                            ? t("counts", {
                                matters: t("matters", { count: category.matterCount }),
                                templates: t("templates", { count: templateCounts.get(category.id) ?? 0 }),
                              })
                            : t("matters", { count: category.matterCount })}
                        </span>
                        {canEdit ? (
                          <span className="set-actions">
                            <Button
                              variant="link"
                              size="sm"
                              aria-label={t("renameOf", { name: category.name })}
                              onClick={() => setDialog({ kind: "rename", category })}
                            >
                              {t("rename")}
                            </Button>
                            <Button
                              variant="link"
                              size="sm"
                              aria-label={t("archiveOf", { name: category.name })}
                              onClick={() => setDialog({ kind: "archive", category })}
                            >
                              {t("archive")}
                            </Button>
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </QueryBoundary>
      </div>
      {canEdit && dialog?.kind === "rename" ? (
        <RenameDialog category={dialog.category} onClose={() => setDialog(null)} />
      ) : null}
      {canEdit && dialog?.kind === "archive" ? (
        <ArchiveDialog
          category={dialog.category}
          onClose={() => setDialog(null)}
          onArchived={() => {
            setDialog(null);
            // The archived row is gone and so is the control that opened the dialog: focus goes to the list.
            setTimeout(() => region.current?.focus(), 0);
          }}
        />
      ) : null}
    </section>
  );
}
