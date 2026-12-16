"use client";
// Index (S-WEB-16c), users and fees. An administrator reads GET /users and may invite, edit (rate included), change the
// administrator flag and the account state, and add or edit external associates. A colleague reads the active people of
// GET /people with no control at all. While the role is pending nothing is requested and nothing admin-only is drawn.
// The API decides every write regardless of what the page shows.
import type { Person, User } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { useMemo, useRef, useState } from "react";
import { Button, EmptyState, Ledger, QueryBoundary, Skeleton } from "@/components/ui";
import { useMe } from "@/lib/me";
import { usePeopleList } from "@/lib/people";
import { useIsAdmin } from "../shell/useIsAdmin";
import { EditUserDialog } from "./EditUserDialog";
import { ExternalDialog } from "./ExternalDialog";
import { InviteDialog } from "./InviteDialog";
import { useUsersList } from "./queries";
import { rateText } from "./rate";
import "./users.css";

type Dialogs =
  { kind: "invite" } | { kind: "edit"; userId: string } | { kind: "external"; personId: string | null } | null;

export function UsersScreen() {
  const admin = useIsAdmin();
  if (admin === true) return <AdminUsers />;
  if (admin === false) return <ColleagueUsers />;
  return <Skeleton />;
}

function AdminUsers() {
  const t = useTranslations("settingsUsers");
  const me = useMe();
  const query = useUsersList(true);
  const [dialog, setDialog] = useState<Dialogs>(null);
  const region = useRef<HTMLDivElement>(null);
  const selfId = me.data?.person.id;

  const editing = dialog?.kind === "edit" ? query.data?.users.find((user) => user.id === dialog.userId) : undefined;
  const externalPerson =
    dialog?.kind === "external" && dialog.personId
      ? query.data?.externals.find((person) => person.id === dialog.personId)
      : undefined;

  return (
    <section className="usr">
      <p className="serif usr-intro">{t("intro")}</p>
      <div className="usr-toolbar">
        <Button onClick={() => setDialog({ kind: "invite" })}>{t("invite.open")}</Button>
      </div>
      <div ref={region} tabIndex={-1} className="usr-region">
        <QueryBoundary query={query}>
          {(data) => (
            <>
              <UsersLedger users={data.users} admin onEdit={(user) => setDialog({ kind: "edit", userId: user.id })} />
              <ExternalsSection
                externals={data.externals}
                onAdd={() => setDialog({ kind: "external", personId: null })}
                onEdit={(person) => setDialog({ kind: "external", personId: person.id })}
              />
            </>
          )}
        </QueryBoundary>
      </div>
      {dialog?.kind === "invite" ? <InviteDialog onClose={() => setDialog(null)} /> : null}
      {editing && query.data ? (
        <EditUserDialog
          key={editing.id}
          user={editing}
          users={query.data.users}
          selfId={selfId}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.kind === "external" && (dialog.personId === null || externalPerson) ? (
        <ExternalDialog {...(externalPerson ? { person: externalPerson } : {})} onClose={() => setDialog(null)} />
      ) : null}
    </section>
  );
}

function ColleagueUsers() {
  const t = useTranslations("settingsUsers");
  const query = usePeopleList({ select: (response) => response.people });
  const split = useMemo(() => {
    const people = query.data ?? [];
    return { users: people.filter((p) => p.kind === "user"), externals: people.filter((p) => p.kind === "external") };
  }, [query.data]);
  return (
    <section className="usr">
      <p className="serif usr-intro">{t("intro")}</p>
      <div className="usr-toolbar">
        <p className="small muted">{t("readOnly")}</p>
      </div>
      <QueryBoundary query={query}>
        {() => (
          <>
            <UsersLedger users={split.users} admin={false} />
            <ExternalsSection externals={split.externals} />
          </>
        )}
      </QueryBoundary>
    </section>
  );
}

function statusOf(person: Person | User): "inactive" | "invited" | "active" {
  if (!person.active) return "inactive";
  return "invitePending" in person && person.invitePending ? "invited" : "active";
}

/* eslint-disable jsx-a11y/no-interactive-element-to-noninteractive-role -- the stylesheet re-displays these rows as stacked cards
   on a phone, which can make a browser drop the table semantics; the roles name them again (Ledger explicitRoles). */
function UsersLedger({
  users,
  admin,
  onEdit,
}: {
  users: readonly (Person | User)[];
  admin: boolean;
  onEdit?: (user: User) => void;
}) {
  const t = useTranslations("settingsUsers.table");
  const common = useTranslations("settingsUsers");
  return (
    <>
      <h2 className="usr-h">{common("usersHeading")}</h2>
      {users.length === 0 ? (
        <EmptyState>{t("empty")}</EmptyState>
      ) : (
        <Ledger
          caption={t("caption")}
          className="usr-ledger"
          explicitRoles
          head={
            <tr role="row">
              <th scope="col" role="columnheader">
                {t("name")}
              </th>
              <th scope="col" role="columnheader">
                {t("role")}
              </th>
              <th scope="col" role="columnheader">
                {t("office")}
              </th>
              {admin ? (
                <th scope="col" role="columnheader">
                  {t("status")}
                </th>
              ) : null}
              <th scope="col" role="columnheader" className="r">
                {t("rate")}
              </th>
              {admin ? (
                <th scope="col" role="columnheader">
                  <span className="sr-only">{t("actions")}</span>
                </th>
              ) : null}
            </tr>
          }
        >
          {users.map((user) => {
            const rate = rateText(user.defaultRateCents);
            const status = statusOf(user);
            return (
              <tr key={user.id} role="row">
                <td role="cell" className="usr-c-name">
                  <span className="usr-name">{user.fullName}</span>
                  {user.isAdmin ? <span className="small muted"> {t("adminMark")}</span> : null}
                </td>
                <td role="cell" data-label={t("role")}>
                  {user.roleTitle ?? ""}
                </td>
                <td role="cell" data-label={t("office")}>
                  {user.office ?? ""}
                </td>
                {admin ? (
                  <td role="cell" data-label={t("status")} className={status === "active" ? undefined : "usr-flag"}>
                    {t(`statusText.${status}`)}
                  </td>
                ) : null}
                <td role="cell" data-label={t("rate")} className="r num">
                  {rate ?? (
                    <>
                      <span aria-hidden="true">—</span>
                      <span className="sr-only">{t("noRate")}</span>
                    </>
                  )}
                </td>
                {admin && onEdit ? (
                  <td role="cell" className="r usr-ac">
                    <Button
                      variant="link"
                      size="sm"
                      aria-label={t("editOf", { name: user.fullName })}
                      onClick={() => onEdit(user as User)}
                    >
                      {t("edit")}
                    </Button>
                  </td>
                ) : null}
              </tr>
            );
          })}
        </Ledger>
      )}
    </>
  );
}

function ExternalsSection({
  externals,
  onAdd,
  onEdit,
}: {
  externals: readonly Person[];
  onAdd?: () => void;
  onEdit?: (person: Person) => void;
}) {
  const t = useTranslations("settingsUsers.externals");
  return (
    <>
      <div className="usr-h-row">
        <h2 className="usr-h">{t("heading")}</h2>
        {onAdd ? (
          <Button size="sm" onClick={onAdd}>
            {t("add")}
          </Button>
        ) : null}
      </div>
      {externals.length === 0 ? (
        <EmptyState>{t("empty")}</EmptyState>
      ) : (
        <Ledger
          caption={t("caption")}
          className="usr-ledger"
          explicitRoles
          head={
            <tr role="row">
              <th scope="col" role="columnheader">
                {t("name")}
              </th>
              <th scope="col" role="columnheader">
                {t("role")}
              </th>
              {onEdit ? (
                <th scope="col" role="columnheader">
                  {t("status")}
                </th>
              ) : null}
              {onEdit ? (
                <th scope="col" role="columnheader">
                  <span className="sr-only">{t("actions")}</span>
                </th>
              ) : null}
            </tr>
          }
        >
          {externals.map((person) => (
            <tr key={person.id} role="row">
              <td role="cell" className="usr-c-name">
                <span className="usr-name">{person.fullName}</span>
              </td>
              <td role="cell" data-label={t("role")} className="muted">
                {person.roleTitle ?? ""}
              </td>
              {onEdit ? (
                <td role="cell" data-label={t("status")}>
                  {person.active ? t("active") : t("inactive")}
                </td>
              ) : null}
              {onEdit ? (
                <td role="cell" className="r usr-ac">
                  <Button
                    variant="link"
                    size="sm"
                    aria-label={t("editOf", { name: person.fullName })}
                    onClick={() => onEdit(person)}
                  >
                    {t("edit")}
                  </Button>
                </td>
              ) : null}
            </tr>
          ))}
        </Ledger>
      )}
    </>
  );
}
/* eslint-enable jsx-a11y/no-interactive-element-to-noninteractive-role */
