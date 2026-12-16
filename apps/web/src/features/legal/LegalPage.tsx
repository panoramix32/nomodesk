import Link from "next/link";
import { useTranslations } from "next-intl";
import { Notice } from "@/components/ui";
import { fillPlaceholders, readSections, type LegalPageKey } from "./content";
import { LegalVersion } from "./LegalVersion";
import "./legal.css";

const COOKIE_FIELDS = ["name", "purpose", "lifetime", "attributes"] as const;
const PLACEHOLDERS = ["office", "address", "contact", "dpo", "host", "mail"] as const;
const isPlaceholder = (name: string): name is (typeof PLACEHOLDERS)[number] =>
  (PLACEHOLDERS as readonly string[]).includes(name);

/**
 * One of the three legal pages (S-WEB-20): a visible draft notice, one h1, the date and version, then the sections as
 * h2. Static text from the catalogue; nothing here needs a session and nothing sets a cookie.
 */
export function LegalPage({ page }: { page: LegalPageKey }) {
  const t = useTranslations("legal");
  const app = useTranslations("common");
  const fill = (text: string) =>
    fillPlaceholders(text, (name) => (isPlaceholder(name) ? t(`placeholder.${name}`) : undefined));
  const sections = readSections(t.raw(`${page}.sections`));

  return (
    <article className="legal" aria-labelledby="legal-title">
      <div className="legal-top">
        <span className="legal-mark">{app("appName")}</span>
        <Link href="/signin" className="legal-back">
          {t("header.signIn")}
        </Link>
      </div>
      <h1 id="legal-title" className="legal-title">
        {t(`${page}.title`)}
      </h1>
      <p className="legal-meta">
        <span>{t("info.date", { date: t("info.dateValue") })}</span>
        <LegalVersion />
      </p>
      <Notice small className="legal-draft">
        <strong>{t("draft.label")}.</strong> {t("draft.text")}
      </Notice>
      <p className="legal-intro">{t(`${page}.intro`)}</p>
      {sections.map((section) => (
        <section key={section.heading} className="legal-section">
          <h2>{section.heading}</h2>
          {section.paragraphs?.map((paragraph) => (
            <p key={paragraph}>{fill(paragraph)}</p>
          ))}
          {section.items ? (
            <ul>
              {section.items.map((item) => (
                <li key={item}>{fill(item)}</li>
              ))}
            </ul>
          ) : null}
        </section>
      ))}
      {page === "cookies" ? (
        <section className="legal-section">
          <h2>{t("cookies.table.heading")}</h2>
          <dl className="legal-cookie">
            {COOKIE_FIELDS.map((field) => (
              <div key={field}>
                <dt>{t(`cookies.table.${field}`)}</dt>
                <dd>{t(`cookies.table.${field}Value`)}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}
    </article>
  );
}
