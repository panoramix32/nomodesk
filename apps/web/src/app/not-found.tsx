import { getTranslations } from "next-intl/server";
import { LinkButton } from "@/components/ui";
import { Main } from "@/components/shell/Main";

export default async function NotFound() {
  const t = await getTranslations("common");
  return (
    <Main className="center-page">
      <p className="kicker">{t("notFound.kicker")}</p>
      <h1>{t("notFound.title")}</h1>
      <p>{t("notFound.body")}</p>
      <LinkButton variant="primary" href="/today">
        {t("notFound.home")}
      </LinkButton>
    </Main>
  );
}
