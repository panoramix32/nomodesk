"use client";
import type { MeResponse } from "@nomodesk/shared";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, QueryBoundary } from "@/components/ui";
import { useSignOut } from "@/features/auth/useSignOut";
import { useMe } from "@/lib/me";
import { ChangePasswordForm } from "./ChangePasswordForm";
import { MyDataPanel } from "./MyDataPanel";

/** The three legal pages (SPEC 11.2 "Information"), readable without a session. */
export const LEGAL_LINKS = [
  { href: "/legal/terms", key: "terms" },
  { href: "/legal/privacy", key: "privacy" },
  { href: "/legal/cookies", key: "cookies" },
] as const;

function Profile({ me }: { me: MeResponse }) {
  const t = useTranslations("account.profile");
  const rows: [string, string | null][] = [
    [t("name"), me.person.fullName],
    [t("email"), me.person.email],
    [t("role"), me.person.roleTitle],
    [t("office"), me.person.office],
  ];
  return (
    <section className="acct-section" aria-labelledby="acct-profile-title">
      <h2 id="acct-profile-title">{t("title")}</h2>
      <p className="acct-lead">{t("note")}</p>
      <dl className="acct-dl">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value ?? t("none")}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Session() {
  const t = useTranslations("account.session");
  const menu = useTranslations("common.accountMenu");
  const { signOut, pending } = useSignOut();
  return (
    <section className="acct-section" aria-labelledby="acct-session-title">
      <h2 id="acct-session-title">{t("title")}</h2>
      <p className="acct-lead">{t("lead")}</p>
      <Button onClick={() => void signOut()} aria-disabled={pending || undefined}>
        {menu("signOut")}
      </Button>
    </section>
  );
}

function LegalLinks() {
  const t = useTranslations("account.legal");
  return (
    <section className="acct-section" aria-labelledby="acct-legal-title">
      <h2 id="acct-legal-title">{t("title")}</h2>
      <p className="acct-lead">{t("lead")}</p>
      <ul className="acct-links">
        {LEGAL_LINKS.map((link) => (
          <li key={link.href}>
            <Link href={link.href}>{t(link.key)}</Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * S-WEB-17, my account: the person's details read-only (the administrator edits them), change password and sign
 * out, the download of the person's own data and the links to the legal pages.
 */
export function AccountScreen() {
  const t = useTranslations("account");
  const me = useMe();
  return (
    <div className="acct">
      <div className="ph">
        <h1>{t("title")}</h1>
      </div>
      <QueryBoundary query={me}>
        {(data) => (
          <div className="acct-grid">
            <Profile me={data} />
            <section className="acct-section">
              <ChangePasswordForm email={data.person.email ?? ""} />
            </section>
            <MyDataPanel />
            <Session />
          </div>
        )}
      </QueryBoundary>
      {/* Outside the boundary: the legal pages stay reachable when the profile cannot be read. */}
      <div className="acct-grid acct-after">
        <LegalLinks />
      </div>
    </div>
  );
}
