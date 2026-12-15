"use client";
// The buttons that lead to the two "new" screens, placed by the pages that own the surrounding layout (the register, the client
// card). "New matter" carries the client when there is one: `/matters/new?clientId=<id>`.
import { useTranslations } from "next-intl";
import { LinkButton, type ButtonVariant } from "@/components/ui";
import { FolderIcon, UserIcon } from "@/components/shell/entry/icons";

export function newMatterHref(clientId?: string): string {
  return clientId ? `/matters/new?clientId=${encodeURIComponent(clientId)}` : "/matters/new";
}

export function NewClientButton() {
  const t = useTranslations("newClient");
  return (
    <LinkButton size="sm" href="/clients/new">
      <UserIcon />
      {t("register")}
    </LinkButton>
  );
}

export function NewMatterButton({ clientId, variant = "secondary" }: { clientId?: string; variant?: ButtonVariant }) {
  const t = useTranslations("newClient");
  return (
    <LinkButton size={variant === "primary" ? "md" : "sm"} variant={variant} href={newMatterHref(clientId)}>
      {variant === "link" ? null : <FolderIcon />}
      {t("newMatter")}
    </LinkButton>
  );
}
