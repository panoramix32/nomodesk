// The structure of a legal page's text in messages/el/legal.json, and the one rule for the office's own details: the
// catalogue holds `{office}`, `{address}` ... and the page shows the bracketed placeholders of `legal.placeholder`.
export const LEGAL_PAGES = ["terms", "privacy", "cookies"] as const;
export type LegalPageKey = (typeof LEGAL_PAGES)[number];

export interface LegalSection {
  heading: string;
  paragraphs?: string[];
  items?: string[];
}

/** Replaces each `{name}` with `lookup(name)`; a name the lookup does not know is left as written. */
export function fillPlaceholders(text: string, lookup: (name: string) => string | undefined): string {
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => lookup(name) ?? whole);
}

/** The sections of a page, read defensively: anything that is not the expected shape is dropped. */
export function readSections(raw: unknown): LegalSection[] {
  if (!Array.isArray(raw)) return [];
  const strings = (value: unknown): string[] | undefined =>
    Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : undefined;
  const sections: LegalSection[] = [];
  for (const entry of raw as unknown[]) {
    if (typeof entry !== "object" || entry === null) continue;
    const { heading, paragraphs, items } = entry as Record<string, unknown>;
    if (typeof heading !== "string") continue;
    sections.push({ heading, paragraphs: strings(paragraphs), items: strings(items) });
  }
  return sections;
}
