import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AUTH_PATHS } from "./auth.js";
import { AUTH_LEVELS, HTTP_METHODS, buildPath, pathParamNames, routeKeys, routes, type RouteDef } from "./routes.js";

// Route keys in the order of the SPEC §5 table.
const SPEC_KEYS = [
  "health", "config", "businessDate", "me", "meReadySeen", "meExport", "calendarFeedStatus", "calendarFeedCreate", "calendarFeedRevoke",
  "practiceSummary", "peopleList", "categoriesList", "templatesList", "register", "clientsList", "clientDuplicates",
  "clientCard", "clientCreate", "clientUpdate", "clientExport", "clientDelete", "matterNextCode", "matterOpen",
  "matterPage", "matterUpdate", "matterArchive", "matterReopen", "matterAnchorDates", "chainReplaceSteps", "timeline",
  "eventCreate", "eventUpdate", "eventDelete", "attachmentUpload", "attachmentDownload", "attachmentDelete", "today",
  "actionCreate", "actionUpdate", "actionDelete", "actionComplete", "actionReopen", "actionQuickTime", "lookup",
  "calendar", "calendarFeedIcs", "financeStatement", "invoicesList", "invoiceRecord", "invoiceDelete", "paymentRecord",
  "paymentDelete", "categoryCreate", "categoryUpdate", "templateCreate", "templateSave", "templateReview",
  "templateArchive", "usersList", "userInvite", "userUpdate", "userResendInvite", "userRemove", "externalCreate",
  "externalUpdate", "auditList",
];

const entries = Object.entries(routes) as Array<[string, RouteDef]>;

describe("route table", () => {
  it("has exactly the SPEC keys, in table order", () => {
    expect(routeKeys).toEqual(SPEC_KEYS);
  });

  it("gives every entry a method, a path, an auth level, a status and a response schema", () => {
    for (const [, def] of entries) {
      expect(HTTP_METHODS).toContain(def.method);
      expect(def.path.startsWith("/")).toBe(true);
      expect(AUTH_LEVELS).toContain(def.auth);
      expect(def.response).toBeInstanceOf(z.ZodType);
      expect([200, 201, 204]).toContain(def.status);
      if (def.status === 204) expect(def.responseKind).toBe("empty");
    }
  });

  it("never repeats a method and path, and leaves the Better Auth paths out", () => {
    const signatures = entries.map(([, def]) => `${def.method} ${def.path}`);
    expect(new Set(signatures).size).toBe(signatures.length);
    for (const authPath of Object.values(AUTH_PATHS)) {
      expect(signatures).not.toContain(`${authPath.method} ${authPath.path}`);
    }
    expect(entries.some(([, def]) => def.path.startsWith("/auth"))).toBe(false);
  });

  it("declares a params schema whose keys are exactly the path parameters", () => {
    for (const [key, def] of entries) {
      const names = pathParamNames(def.path);
      if (names.length === 0) {
        expect(def.params, key).toBeUndefined();
        continue;
      }
      expect(def.params, key).toBeInstanceOf(z.ZodObject);
      expect(Object.keys((def.params as z.ZodObject).shape).sort(), key).toEqual([...names].sort());
    }
  });

  it("has no body on GET routes and rejects unknown keys in every request schema", () => {
    for (const [key, def] of entries) {
      if (def.method === "GET") expect(def.body, key).toBeUndefined();
      for (const part of [def.params, def.query, def.body]) {
        if (!part) continue;
        expect(part, key).toBeInstanceOf(z.ZodObject);
        expect((part as z.ZodObject).def.catchall, key).toBeInstanceOf(z.ZodNever);
      }
    }
  });

  it("marks only health, config and the iCal feed as public", () => {
    expect(entries.filter(([, def]) => def.auth === "public").map(([key]) => key)).toEqual([
      "health",
      "config",
      "calendarFeedIcs",
    ]);
    expect(routes.clientExport.auth).toBe("admin");
    expect(routes.userRemove.auth).toBe("admin");
    expect(routes.invoiceRecord.auth).toBe("user");
  });

  it("serialises every request and response schema to JSON Schema for OpenAPI", () => {
    for (const [key, def] of entries) {
      for (const schema of [def.params, def.query, def.body]) {
        if (schema) expect(() => z.toJSONSchema(schema, { io: "input" }), key).not.toThrow();
      }
      expect(() => z.toJSONSchema(def.response), key).not.toThrow();
    }
  });
});

describe("path building", () => {
  it("fills and encodes parameters", () => {
    expect(buildPath(routes.chainReplaceSteps.path, { matterId: "m 1", chainId: "c/2" })).toBe("/matters/m%201/chains/c%2F2/steps");
    expect(buildPath(routes.health.path)).toBe("/health");
  });

  it("serves the business date to a signed-in user with no params, query or body", () => {
    expect(routes.businessDate).toMatchObject({ method: "GET", path: "/business-date", auth: "user", status: 200, responseKind: "json" });
    const entry: RouteDef = routes.businessDate;
    expect(entry.params).toBeUndefined();
    expect(entry.query).toBeUndefined();
    expect(entry.body).toBeUndefined();
  });

  it("marks one-click time and entry create as idempotent, and only those two", () => {
    const marked = entries.filter(([, def]) => def.idempotent !== undefined).map(([key, def]) => [key, def.idempotent]);
    expect(marked).toEqual([
      ["eventCreate", true],
      ["actionQuickTime", true],
    ]);
    expect(routes.eventCreate).toMatchObject({ method: "POST", path: "/matters/:matterId/events" });
    expect(routes.actionQuickTime).toMatchObject({ method: "POST", path: "/actions/:actionId/quick-time" });
  });

  it("refuses a missing parameter", () => {
    expect(() => buildPath(routes.clientCard.path, {})).toThrow(TypeError);
  });
});
