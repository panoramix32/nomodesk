"use client";
// The "already exists" hint under the name field: a link to each possible duplicate and a reminder that saving is still allowed.
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui";
import type { DuplicateHint as Hint } from "./useDuplicates";

export function DuplicateHint({ id, hint }: { id: string; hint: Hint }) {
  const t = useTranslations("newClient.dup");
  return (
    <div id={id} role="status" className="nc-dup">
      {hint.failed ? (
        <span className="nc-dup-fail">
          {t("failed")}
          <Button variant="link" size="sm" onClick={hint.retry}>
            {t("retry")}
          </Button>
        </span>
      ) : hint.hits.length > 0 ? (
        <p>
          <span>{t("prefix")}</span>{" "}
          {hint.hits.map((hit, position) => (
            <span key={hit.id}>
              {position > 0 ? " · " : null}
              <Link href={`/clients/${hit.id}`}>{hit.name}</Link>{" "}
              <span className="muted">{t("meta", { hasCity: hit.city && hit.city.trim() !== "" ? "yes" : "no", city: hit.city ?? "", count: hit.matterCount })}</span>
            </span>
          ))}
          . {t("continue")}
        </p>
      ) : null}
    </div>
  );
}
