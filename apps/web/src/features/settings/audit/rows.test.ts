// Builder tests of how an access-log row is shown: Athens time, meta as names and counts only, safe catalogue keys.
import { describe, expect, it } from "vitest";
import { auditTime, catalogueKey, metaKey, metaParts } from "./rows";
import { filterQuery } from "./queries";

describe("an access-log row", () => {
  it("shows the instant in Athens time, winter and summer", () => {
    expect(auditTime("2026-12-14T08:15:00.000Z")).toBe("14/12/2026 10:15");
    expect(auditTime("2026-07-01T21:30:00.000Z")).toBe("02/07/2026 00:30");
  });

  it("lists the changed field names first and the counts by key, and invents nothing", () => {
    expect(metaParts({})).toEqual([]);
    expect(metaParts({ stepCount: 3, fields: ["phone", "email"], count: 1 })).toEqual([
      { kind: "fields", names: ["phone", "email"] },
      { kind: "count", key: "count", value: 1 },
      { kind: "count", key: "stepCount", value: 3 },
    ]);
    expect(metaParts({ odd: "text" })).toEqual([{ kind: "other", key: "odd" }]);
  });

  it("uses a catalogue key only for a plain identifier", () => {
    expect(catalogueKey("quick_time")).toBe("quick_time");
    expect(catalogueKey("calendar_feed")).toBe("calendar_feed");
    expect(catalogueKey("a.b")).toBeNull();
    expect(catalogueKey("Read")).toBeNull();
  });
});

describe("a key of an access-log meta member", () => {
  it("allows camelCase identifiers and nothing else", () => {
    expect(metaKey("matterCount")).toBe("matterCount");
    expect(metaKey("leadPersonId")).toBe("leadPersonId");
    expect(metaKey("a.b")).toBeNull();
    expect(metaKey("<invalid key>")).toBeNull();
  });
});

describe("the filters of the access log", () => {
  it("keeps only the filters that are set, so equal filters share one request", () => {
    expect(filterQuery({})).toEqual({});
    expect(filterQuery({ clientId: "", actorId: undefined, from: "2026-12-01" })).toEqual({ from: "2026-12-01" });
    expect(Object.keys(filterQuery({ to: "2026-12-31", clientId: "c" }))).toEqual(["clientId", "to"]);
  });
});
