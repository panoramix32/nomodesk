// The four sections of the index, each its own route under one layout (a navigation of links, not a tablist).
export type SettingsSectionKey = "categories" | "templates" | "users" | "audit";

export interface SettingsSection {
  key: SettingsSectionKey;
  href: string;
  /** Only administrators are offered the link (the page itself answers anyone else with not-found). */
  adminOnly: boolean;
}

export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  { key: "categories", href: "/settings/categories", adminOnly: false },
  { key: "templates", href: "/settings/templates", adminOnly: false },
  { key: "users", href: "/settings/users", adminOnly: false },
  { key: "audit", href: "/settings/audit", adminOnly: true },
];

/** The sections a reader is offered: the administrators' one only once the role is known to be admin. */
export function visibleSections(isAdmin: boolean | undefined): SettingsSection[] {
  return SETTINGS_SECTIONS.filter((section) => !section.adminOnly || isAdmin === true);
}

/** The section the path belongs to (`/settings/templates` and anything below it), or null. */
export function currentSection(pathname: string | null): SettingsSectionKey | null {
  if (!pathname) return null;
  const found = SETTINGS_SECTIONS.find(
    (section) => pathname === section.href || pathname.startsWith(`${section.href}/`),
  );
  return found ? found.key : null;
}
