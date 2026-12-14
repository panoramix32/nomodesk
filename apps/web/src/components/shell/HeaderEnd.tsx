"use client";
// Right-hand end of the header, rendered by AppShell. T-11: the account menu (wide screens) and the account part of the
// "Menu" panel (narrow screens). T-20 adds the lookup trigger and the "new entry" link here.
import { AccountMenu } from "./AccountMenu";
import { MobileMenu } from "./MobileMenu";
import "./account-menu.css";

export function HeaderEnd() {
  return (
    <>
      <AccountMenu />
      <MobileMenu />
    </>
  );
}
