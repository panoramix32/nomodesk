// Hands a file the API produced to the browser's own download. The exports are read with a request first (not opened
// as a plain link) so that a refusal (403, 429 after five exports in an hour) or a broken stream becomes text on the
// screen instead of a download of an error page or of a cut-off ZIP. Nothing is written to browser storage or to the
// console: the bytes live in one object URL that is revoked shortly after the download has been handed over.

/** How long the object URL stays valid after the click (some browsers read it asynchronously). */
export const REVOKE_AFTER_MS = 10_000;

export class DownloadUnsupportedError extends Error {
  constructor() {
    super("download.unsupported");
    this.name = "DownloadUnsupportedError";
  }
}

export class IncompleteFileError extends Error {
  constructor() {
    super("download.incomplete");
    this.name = "IncompleteFileError";
  }
}

/** Starts the browser download of `blob` under `fileName`. Throws DownloadUnsupportedError without object URLs. */
export function saveFile(blob: Blob, fileName: string): void {
  if (typeof URL.createObjectURL !== "function" || typeof document === "undefined") throw new DownloadUnsupportedError();
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = fileName;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(href), REVOKE_AFTER_MS);
  }
}

const EOCD_SIGNATURE = [0x50, 0x4b, 0x05, 0x06];
/** End-of-central-directory record: 22 bytes plus a comment of at most 65 535 bytes. */
const EOCD_MIN = 22;
const EOCD_SEARCH = EOCD_MIN + 0xffff;

async function bytesOf(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === "function") return new Uint8Array(await blob.arrayBuffer());
  return new Uint8Array(await new Response(blob).arrayBuffer());
}

/**
 * True when the ZIP ends with its central directory. A stream the API cut off half way (a failed file read) ends
 * without one, and such a file must not be saved as if it were the export.
 */
export async function isCompleteZip(blob: Blob): Promise<boolean> {
  if (blob.size < EOCD_MIN) return false;
  const tail = await bytesOf(blob.slice(Math.max(0, blob.size - EOCD_SEARCH)));
  for (let at = tail.length - EOCD_MIN; at >= 0; at -= 1) {
    if (EOCD_SIGNATURE.every((byte, offset) => tail[at + offset] === byte)) return true;
  }
  return false;
}

/** A file name that is safe on every desktop system: no path separators, control or reserved characters. */
export function safeFileStem(text: string, fallback: string): string {
  const cleaned = text
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "")
    .slice(0, 80)
    .trim();
  return cleaned === "" ? fallback : cleaned;
}

/** `<client name> - <business date>.zip` */
export function clientExportFileName(clientName: string, businessDate: string | undefined): string {
  const stem = safeFileStem(clientName, "client-export");
  return businessDate ? `${stem} - ${businessDate}.zip` : `${stem}.zip`;
}

/** `nomodesk-my-data-<date>.json`, dated by the export's own timestamp (not the browser clock). */
export function myDataFileName(exportedAt: string): string {
  const day = /^\d{4}-\d{2}-\d{2}/.exec(exportedAt)?.[0];
  return day ? `nomodesk-my-data-${day}.json` : "nomodesk-my-data.json";
}
