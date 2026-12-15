// The rows of the palette, from one answer of GET /lookup and the text typed: clients, then matters, then the two
// "new" rows. Pure, so the order and the targets are tested without a DOM.
import type { LookupClient, LookupMatter, LookupResponse } from "@nomodesk/shared";

export type PaletteSection = "recentClients" | "recentMatters" | "clients" | "matters" | "new";

export type PaletteItem =
  | { kind: "client"; id: string; section: PaletteSection; href: string; client: LookupClient }
  | { kind: "matter"; id: string; section: PaletteSection; href: string; matter: LookupMatter }
  | { kind: "newClient"; id: string; section: "new"; href: string; name: string }
  | { kind: "newMatter"; id: string; section: "new"; href: string };

export const NEW_MATTER_HREF = "/matters/new";

/** Where "Νέος πελάτης «…»" goes: the form with the typed name filled in. */
export function newClientHref(name: string): string {
  return name === "" ? "/clients/new" : `/clients/new?name=${encodeURIComponent(name)}`;
}

export function buildItems(answer: LookupResponse | undefined, typed: string): PaletteItem[] {
  const items: PaletteItem[] = [];
  if (answer) {
    const recent = answer.mode === "recent";
    for (const client of answer.clients) {
      items.push({
        kind: "client",
        id: `c-${client.id}`,
        section: recent ? "recentClients" : "clients",
        href: `/clients/${client.id}`,
        client,
      });
    }
    for (const matter of answer.matters) {
      items.push({
        kind: "matter",
        id: `m-${matter.id}`,
        section: recent ? "recentMatters" : "matters",
        href: `/matters/${matter.id}`,
        matter,
      });
    }
  }
  items.push({ kind: "newClient", id: "new-client", section: "new", href: newClientHref(typed), name: typed });
  items.push({ kind: "newMatter", id: "new-matter", section: "new", href: NEW_MATTER_HREF });
  return items;
}

/** True when the answer holds no client and no matter (the "new" rows are the only ones left). */
export function hasNoResult(items: readonly PaletteItem[]): boolean {
  return items.every((item) => item.section === "new");
}

/** The next index after a key: ArrowDown/ArrowUp wrap around the list. */
export function stepIndex(current: number, delta: 1 | -1, length: number): number {
  if (length <= 0) return 0;
  return (current + delta + length) % length;
}
