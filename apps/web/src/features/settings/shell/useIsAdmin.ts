"use client";
// The one admin check of the three settings cards. `undefined` while GET /me is pending (or failed): a screen renders no
// admin control then, so nothing flashes in and a failed role read fails closed. The API decides every write regardless.
import { useMe } from "@/lib/me";

export function useIsAdmin(): boolean | undefined {
  const me = useMe();
  return me.data ? me.data.person.isAdmin : undefined;
}
