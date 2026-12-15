// Entry names inside the client export ZIP (SPEC §11.2: `files/<matter code>/<file name>`). Every name that reaches the
// archive passes through here, so neither a matter code nor an attachment name can climb out of its folder, name an
// absolute path, hide a control or bidi character, collide with another entry or become a reserved Windows device name.
//
// Rules:
//   - NFC first, so two spellings of one Greek name compare equal;
//   - control characters (C0, DEL, C1) and invisible characters (bidi, zero-width, soft hyphen, tags) are removed;
//   - path separators and the characters Windows refuses (`/ \ : * ? " < > |`) become `-` (a matter code
//     `Φ-2026/041` becomes the folder `Φ-2026-041`);
//   - leading dots and spaces, trailing dots and spaces are trimmed (no `..`, no hidden files, no Windows trailing dot);
//   - a reserved device name (`CON`, `NUL`, `COM1`, …, also with an extension or trailing spaces/dots) gets a `_`;
//   - at most 120 characters, the extension kept;
//   - an empty result becomes the fallback (`file`, `matter`);
//   - duplicates within one folder, ignoring case, accents and final sigma, are numbered: `name.pdf`, `name (2).pdf`.

const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;
/**
 * Invisible characters: the soft hyphen, the Mongolian vowel separator, bidi embeddings, overrides, isolates and marks,
 * zero-width characters, the BOM and the tag characters (U+E0000 to U+E007F).
 */
const FORMATTING = /[\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\u{e0000}-\u{e007f}]/gu;
const SEPARATORS = /[/\\:*?"<>|]/g;
/** A Windows device name as the stem, before an extension or before spaces and dots (`CON`, `nul.txt`, `CON .txt`). */
const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:[ .].*)?$/i;

export const MAX_SEGMENT_LENGTH = 120;

/** Cuts a name to `max` code points, keeping a short extension. */
function cut(name: string, max: number): string {
  const chars = [...name];
  if (chars.length <= max) return name;
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot) : "";
  const extChars = [...ext];
  if (extChars.length > 0 && extChars.length <= 16) {
    const base = [...name.slice(0, dot)].slice(0, max - extChars.length).join("");
    return `${base.replace(/[ .]+$/u, "")}${ext}`;
  }
  return chars.slice(0, max).join("").replace(/[ .]+$/u, "");
}

/** One safe path segment (a folder or a file name), never empty. */
export function safeSegment(raw: string, fallback: string): string {
  let name = raw.normalize("NFC").replace(CONTROL, "").replace(FORMATTING, "").replace(SEPARATORS, "-");
  name = name.replace(/\s+/gu, " ");
  name = name.replace(/^[ .]+/u, "").replace(/[ .]+$/u, "");
  name = cut(name, MAX_SEGMENT_LENGTH);
  if (name === "") return fallback;
  if (RESERVED.test(name)) name = `_${name}`;
  return name;
}

/** `name (n).ext` for the n-th copy of a name. */
function numbered(name: string, n: number): string {
  const dot = name.lastIndexOf(".");
  if (dot > 0) return `${name.slice(0, dot)} (${n})${name.slice(dot)}`;
  return `${name} (${n})`;
}

/**
 * The key two names collide on: without accents and other combining marks, lower-cased, final sigma as sigma. Names
 * that look alike on screen, or that a case-insensitive file system would merge, are numbered apart.
 */
export function collisionKey(name: string): string {
  return name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/ς/g, "σ").normalize("NFC");
}

/** Hands out unique names within one folder; compared by `collisionKey`. */
export class UniqueNames {
  private readonly taken = new Set<string>();

  take(name: string): string {
    let candidate = name;
    for (let n = 2; this.taken.has(collisionKey(candidate)); n += 1) candidate = numbered(name, n);
    this.taken.add(collisionKey(candidate));
    return candidate;
  }
}

/** The folder of each matter code under `files/`, unique among the matters of one export. */
export function matterFolders(codes: readonly { matterId: string; code: string }[]): Map<string, string> {
  const names = new UniqueNames();
  const out = new Map<string, string>();
  for (const { matterId, code } of codes) out.set(matterId, names.take(safeSegment(code, "matter")));
  return out;
}

export interface PlannedFile {
  attachmentId: string;
  matterId: string;
  fileName: string;
}

/**
 * The archive path of every attachment, `files/<folder>/<name>`, unique within its folder. Attachments whose matter has
 * no folder (cannot happen for one client's rows) are left out rather than written to the root.
 */
export function filePaths(files: readonly PlannedFile[], folders: ReadonlyMap<string, string>): Map<string, string> {
  const perFolder = new Map<string, UniqueNames>();
  const out = new Map<string, string>();
  for (const file of files) {
    const folder = folders.get(file.matterId);
    if (!folder) continue;
    let names = perFolder.get(folder);
    if (!names) {
      names = new UniqueNames();
      perFolder.set(folder, names);
    }
    out.set(file.attachmentId, `files/${folder}/${names.take(safeSegment(file.fileName, "file"))}`);
  }
  return out;
}

/** The Content-Disposition of the export: an ASCII file name built from the client id only. */
export function exportDisposition(clientId: string): string {
  const safeId = clientId.replace(/[^0-9a-f-]/gi, "");
  return `attachment; filename="client-export-${safeId}.zip"`;
}
