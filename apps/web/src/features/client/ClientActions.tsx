"use client";
import type { Client } from "@nomodesk/shared";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { FolderIcon } from "@/components/shell/entry/icons";
import { Button, LinkButton } from "@/components/ui";
import { newMatterHref } from "@/features/new-client/EntryButtons";
import { EditClientDialog } from "./edit/EditClientDialog";

export interface ClientActionsProps {
  client: Client;
  /** True when the client has at least one active matter. */
  hasActiveMatter: boolean;
}

/** Buttons beside the client name: a new matter for this client, and the edit dialog. */
export function ClientActions({ client }: ClientActionsProps) {
  const t = useTranslations("newClient");
  const [editing, setEditing] = useState(false);
  return (
    <>
      <LinkButton size="sm" href={newMatterHref(client.id)}>
        <FolderIcon />
        {t("newMatter")}
      </LinkButton>
      <Button size="sm" onClick={() => setEditing(true)}>
        {t("edit.open")}
      </Button>
      {editing ? <EditClientDialog client={client} onClose={() => setEditing(false)} /> : null}
    </>
  );
}
