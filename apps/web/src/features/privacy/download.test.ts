import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DownloadUnsupportedError,
  REVOKE_AFTER_MS,
  clientExportFileName,
  isCompleteZip,
  myDataFileName,
  safeFileStem,
  saveFile,
} from "./download";

/** The smallest valid ZIP: an end-of-central-directory record and nothing else. */
const EMPTY_ZIP = new Uint8Array([0x50, 0x4b, 0x05, 0x06, ...new Array<number>(18).fill(0)]);

describe("isCompleteZip", () => {
  it("accepts a ZIP that ends with its central directory, also behind a comment", async () => {
    expect(await isCompleteZip(new Blob([EMPTY_ZIP]))).toBe(true);
    const local = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6]);
    expect(await isCompleteZip(new Blob([local, EMPTY_ZIP, new Uint8Array(300)]))).toBe(true);
  });

  it("refuses a stream cut off before the central directory", async () => {
    expect(await isCompleteZip(new Blob([new Uint8Array([0x50, 0x4b, 0x03, 0x04])]))).toBe(false);
    expect(await isCompleteZip(new Blob([new Uint8Array(4096)]))).toBe(false);
    expect(await isCompleteZip(new Blob([]))).toBe(false);
  });
});

describe("file names", () => {
  it("removes path separators, reserved and control characters", () => {
    expect(safeFileStem('a/b\\c:d*e?f"g<h>i|j\u0001k', "x")).toBe("a b c d e f g h i j k");
    expect(safeFileStem("  name.  ", "x")).toBe("name");
    expect(safeFileStem("///", "fallback")).toBe("fallback");
    expect(safeFileStem("y".repeat(200), "x")).toHaveLength(80);
  });

  it("names the client export after the client and the business date", () => {
    expect(clientExportFileName("Acme S.A.", "2026-12-14")).toBe("Acme S.A - 2026-12-14.zip");
    expect(clientExportFileName("Acme", undefined)).toBe("Acme.zip");
  });

  it("dates the own-data file by the export's timestamp", () => {
    expect(myDataFileName("2026-12-14T08:00:00.000Z")).toBe("nomodesk-my-data-2026-12-14.json");
    expect(myDataFileName("garbage")).toBe("nomodesk-my-data.json");
  });
});

describe("saveFile", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("clicks a hidden anchor with the download name, removes it and revokes the object URL later", () => {
    vi.useFakeTimers();
    const created = vi.fn(() => "blob:test-1");
    const revoked = vi.fn();
    Object.assign(URL, { createObjectURL: created, revokeObjectURL: revoked });
    const clicks: { href: string; download: string; attached: boolean }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicks.push({ href: this.href, download: this.download, attached: this.isConnected });
    });

    saveFile(new Blob(["x"]), "file.zip");

    expect(clicks).toEqual([{ href: "blob:test-1", download: "file.zip", attached: true }]);
    expect(document.querySelectorAll("a[download]")).toHaveLength(0);
    expect(revoked).not.toHaveBeenCalled();
    vi.advanceTimersByTime(REVOKE_AFTER_MS);
    expect(revoked).toHaveBeenCalledWith("blob:test-1");
  });

  it("refuses without object URLs instead of failing silently", () => {
    Object.assign(URL, { createObjectURL: undefined });
    expect(() => saveFile(new Blob(["x"]), "file.zip")).toThrow(DownloadUnsupportedError);
  });
});
