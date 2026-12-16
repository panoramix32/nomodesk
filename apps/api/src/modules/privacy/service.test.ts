import { describe, expect, it } from "vitest";
import type { AuditRow } from "../audit/repo.js";
import type { PersonRow } from "../people/repo.js";
import {
  buildMyDataExport,
  confirmsClientName,
  INCOMPLETE_NOTICE_NAME,
  incompleteNotice,
  isRemovedUser,
  isRetryableConflict,
  planClientArchive,
  referencedPeople,
  removalFields,
  sqlStateOf,
  withConflictRetry,
  type ClientExportData,
} from "./service.js";

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const AT = new Date("2026-12-14T07:00:00.000Z");

describe("confirmsClientName", () => {
  it("accepts the exact name, also in another Unicode composition", () => {
    expect(confirmsClientName("Ιατρικό Κέντρο Καλαμαριάς Ι.Κ.Ε.", "Ιατρικό Κέντρο Καλαμαριάς Ι.Κ.Ε.")).toBe(true);
    expect(confirmsClientName("Ιατρικό Κέντρο", "Ιατρικό Κέντρο")).toBe(true);
  });

  it("refuses the short name, another case, extra spaces or a prefix", () => {
    const name = "Ιατρικό Κέντρο Καλαμαριάς Ι.Κ.Ε.";
    for (const typed of ["Ιατρ. Κέντρο Καλαμαριάς", "ιατρικό κέντρο καλαμαριάς ι.κ.ε.", ` ${name}`, `${name} `, "Ιατρικό"]) {
      expect(confirmsClientName(typed, name)).toBe(false);
    }
  });
});

describe("conflict retry", () => {
  const deadlock = Object.assign(new Error("deadlock"), { code: "40P01" });
  const wrapped = Object.assign(new Error("query failed"), { cause: { code: "40001" } });

  it("recognises deadlocks and serialisation failures, also wrapped by Drizzle", () => {
    expect(sqlStateOf(deadlock)).toBe("40P01");
    expect(isRetryableConflict(deadlock)).toBe(true);
    expect(isRetryableConflict(wrapped)).toBe(true);
    expect(isRetryableConflict(Object.assign(new Error("fk"), { code: "23503" }))).toBe(false);
    expect(isRetryableConflict(new Error("plain"))).toBe(false);
  });

  it("runs again after a conflict and stops after the last attempt", async () => {
    let calls = 0;
    await expect(
      withConflictRetry(async () => {
        calls += 1;
        if (calls < 3) throw deadlock;
        return "done";
      }),
    ).resolves.toBe("done");
    expect(calls).toBe(3);

    calls = 0;
    await expect(
      withConflictRetry(async () => {
        calls += 1;
        throw deadlock;
      }, 2),
    ).rejects.toBe(deadlock);
    expect(calls).toBe(2);
  });

  it("never repeats any other failure", async () => {
    let calls = 0;
    const other = new Error("no");
    await expect(
      withConflictRetry(async () => {
        calls += 1;
        throw other;
      }),
    ).rejects.toBe(other);
    expect(calls).toBe(1);
  });
});

describe("user removal fields", () => {
  it("names the fields a removal clears, the admin flag included, and recognises a removed person", () => {
    expect(removalFields({ active: true, email: "a@b.test", authUserId: "x", isAdmin: false })).toEqual(["active", "email", "authUserId"]);
    expect(removalFields({ active: true, email: "a@b.test", authUserId: "x", isAdmin: true })).toEqual([
      "active", "isAdmin", "email", "authUserId",
    ]);
    expect(removalFields({ active: false, email: "a@b.test", authUserId: null, isAdmin: false })).toEqual(["email"]);
    expect(removalFields({ active: false, email: null, authUserId: null, isAdmin: true })).toEqual(["isAdmin"]);
    expect(isRemovedUser({ active: false, email: null, authUserId: null, isAdmin: false })).toBe(true);
    expect(isRemovedUser({ active: false, email: null, authUserId: "x", isAdmin: false })).toBe(false);
    expect(isRemovedUser({ active: false, email: null, authUserId: null, isAdmin: true })).toBe(false);
  });
});

function auditRow(n: number, actor: string | null, clientId: string | null): AuditRow {
  return {
    id: ID(900 + n),
    practiceId: ID(1),
    at: new Date(AT.getTime() - n * 60_000),
    actorPersonId: actor,
    action: "view",
    entityType: "client",
    entityId: clientId,
    clientId,
    matterId: null,
    ip: "198.51.100.9",
    requestId: `req-${n}`,
    meta: { count: 1 },
  } as AuditRow;
}

describe("buildMyDataExport", () => {
  it("holds the profile and the given rows with the person's name as actor", () => {
    const person = {
      id: ID(2), practiceId: ID(1), kind: "user", fullName: "Νίκος Παπαδάκης", initials: "ΝΠ", roleTitle: null, office: null,
      email: "nikos@office.example.test", defaultRateCents: 11000, isAdmin: false, active: true, authUserId: "auth-2",
      readySeenAt: null, createdAt: AT, updatedAt: AT,
    } as PersonRow;
    const out = buildMyDataExport(person, [auditRow(1, ID(2), ID(5))], AT);
    expect(out.exportedAt).toBe(AT.toISOString());
    expect(out.person).toMatchObject({ id: ID(2), fullName: "Νίκος Παπαδάκης", email: "nikos@office.example.test" });
    expect(out.person).not.toHaveProperty("authUserId");
    expect(out.auditEntries).toEqual([expect.objectContaining({ id: ID(901), actorName: "Νίκος Παπαδάκης", meta: { count: 1 } })]);
  });
});

function exportData(overrides: Partial<ClientExportData> = {}): ClientExportData {
  const client = {
    id: ID(10), practiceId: ID(1), name: "Πελάτης", shortName: null, type: "legal", taxId: null, city: null, contactName: null,
    phone: null, email: null, dropboxRef: null, clientSince: null, nameSearch: "πελατης", createdBy: ID(2), createdAt: AT, updatedAt: AT,
  } as ClientExportData["client"];
  return {
    client, matters: [], matterPeople: [], anchorDates: [], chains: [], steps: [], events: [], links: [], attachments: [],
    invoices: [], payments: [], audit: [], people: [], ...overrides,
  };
}

describe("incompleteNotice", () => {
  it("is plain text in English and Greek with the count and nothing else of the client", () => {
    const text = incompleteNotice(2);
    expect(text).toContain("INCOMPLETE EXPORT");
    expect(text).toContain("ΜΗ ΠΛΗΡΗΣ ΕΞΑΓΩΓΗ");
    expect(text).toContain("2 stored file(s)");
    expect(text).toContain("missingAttachmentIds");
    expect(INCOMPLETE_NOTICE_NAME).toMatch(/^[A-Za-z0-9_.-]+$/);
  });
});

describe("planClientArchive", () => {
  it("plans a valid archive for a client with no matters and no files", () => {
    const plan = planClientArchive(exportData(), AT);
    expect(plan.documents.map((d) => d.name)).toEqual(["client.json", "access-log.json"]);
    expect(plan.files).toEqual([]);
    const doc = JSON.parse(plan.documents[0]?.body ?? "{}") as Record<string, unknown>;
    expect(doc).toMatchObject({ client: { id: ID(10), name: "Πελάτης" }, matters: [], invoices: [] });
    expect(doc.client).not.toHaveProperty("nameSearch");
    expect(doc.client).not.toHaveProperty("practiceId");
    expect(plan.counts).toEqual({
      matterCount: 0, stepCount: 0, eventCount: 0, linkCount: 0, fileCount: 0, invoiceCount: 0, paymentCount: 0,
    });
    expect(JSON.parse(plan.manifest([]))).toMatchObject({ files: [], missingAttachmentIds: [], complete: true });
  });

  it("nests rows under their matter and entry, keeps link order, and never exposes a storage key", () => {
    const matter = {
      id: ID(20), practiceId: ID(1), clientId: ID(10), code: "Φ-2026/041", year: 2026, seq: 41, categoryId: ID(3), templateId: null,
      title: "Τίτλος", titleSearch: "τιτλος", status: "active", leadPersonId: ID(2), counterparty: null, dropboxRef: null, rateCents: null,
      openedOn: "2026-10-01", closedOn: null, createdBy: ID(2), createdAt: AT, updatedAt: AT, categoryName: "Ενοχικό",
    } as ClientExportData["matters"][number];
    const event = { id: ID(30), practiceId: ID(1), matterId: ID(20), authorPersonId: ID(4), createdBy: ID(4) } as ClientExportData["events"][number];
    const links = [
      { id: ID(41), practiceId: ID(1), eventId: ID(30), url: "https://example.test/b", label: null, kind: "other", position: 0 },
      { id: ID(40), practiceId: ID(1), eventId: ID(30), url: "https://example.test/a", label: null, kind: "other", position: 1 },
    ] as ClientExportData["links"];
    const attachment = (n: number, fileName: string) => ({
      id: ID(50 + n), eventId: ID(30), matterId: ID(20), clientId: ID(10), fileName, mimeType: "application/pdf", sizeBytes: 3,
      sha256: "abc", storageKey: `p/${ID(1)}/c/${ID(10)}/m/${ID(20)}/${ID(50 + n)}`, uploadedBy: ID(4), createdAt: AT,
    });
    const data = exportData({
      matters: [matter],
      events: [event],
      links,
      attachments: [attachment(1, "Αίτηση.pdf"), attachment(2, "Αίτηση.pdf")],
      audit: [auditRow(1, ID(6), ID(10))],
    });
    expect(referencedPeople(data)).toEqual([ID(2), ID(4), ID(6)]);

    const plan = planClientArchive(data, AT);
    expect(plan.files.map((f) => f.path)).toEqual(["files/Φ-2026-041/Αίτηση.pdf", "files/Φ-2026-041/Αίτηση (2).pdf"]);
    const text = plan.documents.map((d) => d.body).join("\n");
    expect(text).not.toContain("p/");
    expect(text).not.toContain("titleSearch");
    const doc = JSON.parse(plan.documents[0]?.body ?? "{}") as {
      matters: Array<{ events: Array<{ links: Array<{ id: string }>; attachments: Array<{ archivePath: string }> }> }>;
    };
    expect(doc.matters[0]?.events[0]?.links.map((l) => l.id)).toEqual([ID(41), ID(40)]);
    expect(doc.matters[0]?.events[0]?.attachments.map((a) => a.archivePath)).toEqual(plan.files.map((f) => f.path));
    const log = JSON.parse(plan.documents[1]?.body ?? "{}") as { entries: Array<{ id: string }> };
    expect(log.entries.map((e) => e.id)).toEqual([ID(901)]);

    const manifest = JSON.parse(plan.manifest([ID(52)])) as {
      files: Array<{ attachmentId: string }>;
      missingAttachmentIds: string[];
      complete: boolean;
    };
    expect(manifest.complete, "an export with a missing file is not complete").toBe(false);
    expect(manifest.files.map((f) => f.attachmentId)).toEqual([ID(51)]);
    expect(manifest.missingAttachmentIds).toEqual([ID(52)]);
  });

  it("names a file with its stored type's extension in the archive and numbers duplicates after that", () => {
    const matter = { id: ID(20), code: "Φ-2026/041" } as ClientExportData["matters"][number];
    const event = { id: ID(30), practiceId: ID(1), matterId: ID(20), authorPersonId: ID(4), createdBy: ID(4) } as ClientExportData["events"][number];
    const attachment = (n: number, fileName: string, mimeType: string) => ({
      id: ID(50 + n), eventId: ID(30), matterId: ID(20), clientId: ID(10), fileName, mimeType, sizeBytes: 3,
      sha256: "abc", storageKey: `p/${ID(1)}/c/${ID(10)}/m/${ID(20)}/${ID(50 + n)}`, uploadedBy: ID(4), createdAt: AT,
    });
    const data = exportData({
      matters: [matter],
      events: [event],
      attachments: [
        attachment(1, "a.html", "application/pdf"),
        attachment(2, "a.html.pdf", "application/pdf"),
        attachment(3, "σημείωμα.pdf", "image/png"),
        attachment(4, "Αίτηση.pdf", "application/pdf"),
      ],
    });
    const plan = planClientArchive(data, AT);
    expect(plan.files.map((f) => f.path)).toEqual([
      "files/Φ-2026-041/a.html.pdf",
      "files/Φ-2026-041/a.html (2).pdf",
      "files/Φ-2026-041/σημείωμα.pdf.png",
      "files/Φ-2026-041/Αίτηση.pdf",
    ]);
  });
});
