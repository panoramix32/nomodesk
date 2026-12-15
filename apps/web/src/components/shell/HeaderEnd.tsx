"use client";
// Right-hand end of the header, rendered by AppShell. T-11: the account menu (wide screens) and the account part of the
// "Menu" panel (narrow screens). T-20: the lookup button and the "new entry" link in front of them, and the one lookup
// palette of the shell with its keys.
import { AccountMenu } from "./AccountMenu";
import { HeaderEntries } from "./entry/HeaderEntries";
import { LookupHost } from "./entry/LookupHost";
import { MobileMenu } from "./MobileMenu";
import "./account-menu.css";

export function HeaderEnd() {
  return (
    <LookupHost>
      <HeaderEntries />
      <AccountMenu />
      <MobileMenu />
    </LookupHost>
  );
}
