import type { ReactNode } from "react";
import { SettingsFrame } from "@/features/settings/shell";

/** The layout of the four sections of the index: heading and sub-navigation, the section in the slot below. */
export default function SettingsLayout({ children }: { children: ReactNode }) {
  return <SettingsFrame>{children}</SettingsFrame>;
}
