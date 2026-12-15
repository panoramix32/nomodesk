// Navigation registry (integration file: T-4 creates it with no destination enabled, T-11 enables the Today screen, T-25 the
// rest). The shell shows `NAV_ITEMS` in this order, filtered by `ENABLED_NAV`, so a link never points at a page that does
// not exist yet. `labelKey` is a key of the `common.nav` namespace.
export const NAV_ITEMS = [
  { key: "today", href: "/today", labelKey: "today" },
  { key: "register", href: "/register", labelKey: "register" },
  { key: "calendar", href: "/calendar", labelKey: "calendar" },
  { key: "finance", href: "/finance", labelKey: "finance" },
  { key: "settings", href: "/settings", labelKey: "settings" },
] as const;

export type NavItem = (typeof NAV_ITEMS)[number];
export type NavKey = NavItem["key"];

/** Destinations that exist and are shown: all five since wave 3 (T-25). */
export const ENABLED_NAV: NavKey[] = ["today", "register", "calendar", "finance", "settings"];
