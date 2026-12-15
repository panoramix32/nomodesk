// Wave 2 acceptance test of the demo files (SPEC §9): the seed command, run with working storage (a directory), stores
// the ten files of the prototype under their names, and each downloads through the API as a valid file of its type.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SEED_UPLOADS } from "../../src/seed/data/uploads.js";
import type { TestApp } from "../helpers/index.js";
import { truncateAll } from "../helpers/index.js";
import { cliEnv, runCli } from "../helpers/ac/cli.js";
import { count, personByName, SEED_PASSWORD, sql } from "../helpers/ac/office.js";
import { sha256Hex } from "../helpers/ac/files.js";
import { appFor, call, SEEDED_NAMES } from "../helpers/ac/wave2.js";

let app: TestApp | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

describe("AC-SEED-7: the seeded files", () => {
  it("AC-SEED-7: the seed with working storage leaves 10 attachments under the prototype's names, the first on Φ-2026/041, each downloading as a valid PDF or DOCX", async () => {
    await truncateAll();
    const dir = mkdtempSync(join(tmpdir(), "nomodesk-seed-"));
    const storage = { STORAGE_DRIVER: "fs", STORAGE_FS_DIR: dir };
    const seeded = await runCli("src/seed.ts", [], cliEnv({ SEED_USER_PASSWORD: SEED_PASSWORD, DEMO_MODE: "true", ...storage }));
    expect(seeded.exitCode, seeded.output).toBe(0);

    const rows = await sql<{ id: string; file_name: string; mime_type: string; size_bytes: string; sha256: string; code: string }>(
      `select a.id, a.file_name, a.mime_type, a.size_bytes::text as size_bytes, a.sha256, m.code
         from attachments a join matters m on m.id = a.matter_id order by a.file_name`,
    );
    expect(rows.map((r) => r.file_name).sort()).toEqual(SEED_UPLOADS.map((u) => u.fileName).sort());
    expect(await count("attachments")).toBe(10);
    expect(rows.find((r) => r.file_name === "Γνωμοδότηση ΒΟΡΤΥΠ 24-11-2026.pdf")?.code).toBe("Φ-2026/041");

    const mt = await personByName(SEEDED_NAMES.mt);
    app = await appFor({ mt }, { config: storage as never });
    for (const row of rows) {
      const res = await call(app, "mt", "GET", `/attachments/${row.id}/download`);
      expect(res.statusCode, row.file_name).toBe(200);
      const bytes = res.rawPayload;
      expect(bytes.length, row.file_name).toBe(Number(row.size_bytes));
      expect(sha256Hex(bytes), row.file_name).toBe(row.sha256);
      if (row.file_name.endsWith(".pdf")) {
        expect(row.mime_type).toBe("application/pdf");
        expect(bytes.subarray(0, 5).toString("latin1"), row.file_name).toBe("%PDF-");
        expect(bytes.subarray(-1024).toString("latin1"), row.file_name).toContain("%%EOF");
      } else {
        expect(row.mime_type).toBe(DOCX);
        expect(bytes.subarray(0, 4).toString("latin1"), row.file_name).toBe("PK\u0003\u0004");
        expect(bytes.toString("latin1"), row.file_name).toContain("word/document.xml");
      }
    }
  });
});
