// Wave 3 mocked API for administration and data controls: everything of waves 1 and 2 (installDemoApiW2) plus the admin
// routes the Ευρετήριο screens, the client data controls and the audit viewer call: categories, templates, users, external
// associates, the access log, client export and deletion, own-data export. State survives between calls inside a test
// (a category that was added is in the next GET /categories), the seed arrays this file changes are put back when the
// test ends, and every answer is parsed with the shared schema of its route. Role rules follow the route table: a route
// with auth "admin" answers 403 to anyone else.
import {
  AuditListResponse,
  CategoryListResponse,
  CategorySchema,
  CreateCategoryRequest,
  DeleteClientRequest,
  MyDataExport,
  PROBLEM_CODES,
  PersonSchema,
  SaveExternalRequest,
  SaveTemplateRequest,
  TemplateListResponse,
  TemplateSchema,
  UpdateCategoryRequest,
  UpdateUserRequest,
  UserListResponse,
  UserSchema,
  normalizeGreek,
  type AuditEntry,
  type Category,
  type Template,
} from "@nomodesk/shared";
import { http, HttpResponse } from "msw";
import { onTestFinished } from "vitest";
import { server } from "../setup/server";
import { CLIENTS, EXTERNALS, MATTERS, USERS } from "./demo-data";
import { API, categoriesResponse, ids, meResponse, person, problem } from "./demo-api";
import { installDemoApiW2, templatesResponse, type DemoApiW2, type DemoApiW2Options } from "./demo-api-w2";

function guid(kind: number, n: number): string {
  return `${kind.toString(16).padStart(8, "0")}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
}

/** The access log of the demo day: NP opened the card of ΒΟΡΤΥΠ at 10:15 (08:15 UTC), the newest row of that client. */
export function seededAuditRows(): AuditEntry[] {
  const row = (n: number, at: string, actor: string, action: string, entityType: string, clientKey: string | null, entityKey: string | null): AuditEntry => ({
    id: guid(13, n),
    at,
    actorPersonId: ids.person(actor),
    actorName: USERS.find((u) => u.id === actor)?.name ?? null,
    action,
    entityType,
    entityId: entityKey,
    clientId: clientKey ? ids.client(clientKey) : null,
    matterId: null,
    ip: "203.0.113.7",
    requestId: `req-audit-${n}`,
    meta: {},
  });
  return [
    row(5, "2026-12-14T08:40:00.000Z", "NP", "read", "client", "c4", ids.client("c4")),
    row(4, "2026-12-14T08:15:00.000Z", "NP", "read", "client", "c1", ids.client("c1")),
    row(3, "2026-12-14T07:00:00.000Z", "MT", "update", "client", "c1", ids.client("c1")),
    row(2, "2026-12-13T09:30:00.000Z", "ES", "read", "client", "c3", ids.client("c3")),
    row(1, "2026-12-12T09:00:00.000Z", "TL", "read", "client", "c2", ids.client("c2")),
  ];
}

export interface AdminApi extends DemoApiW2 {
  /** The categories the API holds (archived ones included), in creation order. */
  categories: Category[];
  /** The templates the API holds (archived ones included). */
  templates: Template[];
  /** The access log the API holds, in any order (the route sorts newest first). */
  auditRows: AuditEntry[];
  /** Counts of the requests that were answered 403 (a role refused). */
  refused(): number;
}

export interface AdminApiOptions extends DemoApiW2Options {
  /** Replaces the access log. */
  audit?: AuditEntry[];
}

const sameName = (a: string, b: string): boolean => normalizeGreek(a) === normalizeGreek(b);

/** Registers the handlers of waves 1 and 2 and, over them, the administration routes. */
export function installAdminApi(options: AdminApiOptions = {}): AdminApi {
  const base = installDemoApiW2(options);
  const snapshots = { users: structuredClone(USERS), externals: structuredClone(EXTERNALS), matters: structuredClone(MATTERS) };
  onTestFinished(() => {
    USERS.splice(0, USERS.length, ...snapshots.users);
    EXTERNALS.splice(0, EXTERNALS.length, ...snapshots.externals);
    MATTERS.splice(0, MATTERS.length, ...snapshots.matters);
  });

  let current: string | null = options.user === undefined ? "MT" : options.user;
  let refusals = 0;
  const categories: Category[] = categoriesResponse().categories.map((c) => CategorySchema.parse(c));
  const templates: Template[] = templatesResponse().templates.map((t) => TemplateSchema.parse(t));
  const auditRows = options.audit ?? seededAuditRows();
  let nextCategory = 100;
  let nextTemplate = 100;
  let nextExternal = 6;

  const isAdmin = (): boolean => USERS.find((u) => u.id === current)?.admin === true;
  const guard = (answer: () => Response, admin = false): Response => {
    if (current === null) return problem(401, PROBLEM_CODES.unauthenticated);
    if (admin && !isAdmin()) {
      refusals += 1;
      return problem(403, PROBLEM_CODES.forbidden);
    }
    return answer();
  };
  const note = async (request: Request): Promise<unknown> => {
    let body: unknown = null;
    if (!["GET", "HEAD", "DELETE"].includes(request.method) || request.headers.get("content-type")?.includes("json")) {
      body = await request.clone().json().catch(() => null);
    }
    base.recorded.push({ method: request.method, path: new URL(request.url).pathname, body });
    return body;
  };
  const invalid = (): Response => problem(400, PROBLEM_CODES.validation);

  const api: AdminApi = {
    ...base,
    setUser: (key) => {
      current = key;
      base.setUser(key);
    },
    categories,
    templates,
    auditRows,
    refused: () => refusals,
  };

  const userKeyOf = (personId: string): string | undefined => USERS.find((u) => ids.person(u.id) === personId)?.id;
  const externalKeyOf = (personId: string): string | undefined => EXTERNALS.find((x) => ids.person(x.id) === personId)?.id;
  const adminCount = (): number => USERS.filter((u) => u.admin === true).length;

  // ---- categories --------------------------------------------------------------------------------------------------
  server.use(
    http.get(`${API}/categories`, () =>
      guard(() =>
        HttpResponse.json(
          CategoryListResponse.parse({ categories: categories.filter((c) => !c.archived).sort((a, b) => a.sortOrder - b.sortOrder) }),
        ),
      ),
    ),
    http.post(`${API}/categories`, async ({ request }) => {
      const body = await note(request);
      return guard(() => {
        const parsed = CreateCategoryRequest.safeParse(body);
        if (!parsed.success) return invalid();
        if (categories.some((c) => sameName(c.name, parsed.data.name))) return problem(409, PROBLEM_CODES.categoryDuplicateName);
        const created = CategorySchema.parse({
          id: guid(5, nextCategory++),
          name: parsed.data.name,
          groupName: parsed.data.groupName,
          sortOrder: parsed.data.sortOrder ?? Math.max(...categories.map((c) => c.sortOrder)) + 1,
          archived: false,
          matterCount: 0,
        });
        categories.push(created);
        return HttpResponse.json(created, { status: 201 });
      }, true);
    }),
    http.patch(`${API}/categories/:categoryId`, async ({ params, request }) => {
      const body = await note(request);
      return guard(() => {
        const found = categories.find((c) => c.id === params.categoryId);
        if (!found) return problem(404, PROBLEM_CODES.notFound);
        const parsed = UpdateCategoryRequest.safeParse(body);
        if (!parsed.success) return invalid();
        const name = parsed.data.name;
        if (name !== undefined && categories.some((c) => c !== found && sameName(c.name, name))) {
          return problem(409, PROBLEM_CODES.categoryDuplicateName);
        }
        Object.assign(found, parsed.data);
        return HttpResponse.json(CategorySchema.parse(found));
      }, true);
    }),

    // ---- templates -------------------------------------------------------------------------------------------------
    http.get(`${API}/templates`, ({ request }) =>
      guard(() => {
        const categoryId = new URL(request.url).searchParams.get("categoryId");
        return HttpResponse.json(
          TemplateListResponse.parse({
            templates: templates.filter((t) => !t.archived && (!categoryId || t.categoryId === categoryId)).sort((a, b) => a.sortOrder - b.sortOrder),
          }),
        );
      }),
    ),
  );

  function buildTemplate(id: string, body: SaveTemplateRequest, previous?: Template): Template {
    const parsed = SaveTemplateRequest.parse(body);
    const anchors = parsed.anchors.map((a, index) => ({ id: guid(11, 100 * (nextTemplate % 50) + index + 1), label: a.label, sortOrder: index + 1 }));
    const steps = parsed.steps.map((s, index) => {
      const anchor = s.anchorLabel ? anchors.find((a) => a.label === s.anchorLabel) : undefined;
      return {
        id: guid(12, 1000 * (nextTemplate % 50) + index + 1),
        position: index + 1,
        title: s.title,
        howNote: s.howNote ?? null,
        anchorId: anchor?.id ?? null,
        anchorLabel: anchor?.label ?? null,
        offsetValue: s.offsetValue,
        offsetUnit: s.offsetUnit,
        ownerMode: s.ownerMode,
        ownerPersonId: s.ownerMode === "person" ? (s.ownerPersonId ?? null) : null,
        isDeadline: s.isDeadline,
      };
    });
    const stepsChanged = previous === undefined || JSON.stringify(previous.steps.map(({ id: _id, ...rest }) => rest)) !== JSON.stringify(steps.map(({ id: _id, ...rest }) => rest));
    return TemplateSchema.parse({
      id,
      categoryId: parsed.categoryId,
      name: parsed.name,
      sortOrder: parsed.sortOrder ?? previous?.sortOrder ?? Math.max(0, ...templates.map((t) => t.sortOrder)) + 1,
      reviewedAt: stepsChanged ? null : (previous?.reviewedAt ?? null),
      reviewedBy: stepsChanged ? null : (previous?.reviewedBy ?? null),
      archived: false,
      anchors,
      steps,
    });
  }

  server.use(
    http.post(`${API}/templates`, async ({ request }) => {
      const body = await note(request);
      return guard(() => {
        const parsed = SaveTemplateRequest.safeParse(body);
        if (!parsed.success) return invalid();
        nextTemplate += 1;
        const created = buildTemplate(guid(6, nextTemplate), parsed.data);
        templates.push(created);
        return HttpResponse.json(created, { status: 201 });
      }, true);
    }),
    http.put(`${API}/templates/:templateId`, async ({ params, request }) => {
      const body = await note(request);
      return guard(() => {
        const index = templates.findIndex((t) => t.id === params.templateId);
        if (index < 0) return problem(404, PROBLEM_CODES.notFound);
        const parsed = SaveTemplateRequest.safeParse(body);
        if (!parsed.success) return invalid();
        nextTemplate += 1;
        const saved = buildTemplate(templates[index]!.id, parsed.data, templates[index]);
        templates[index] = saved;
        return HttpResponse.json(saved);
      }, true);
    }),
    http.post(`${API}/templates/:templateId/review`, async ({ params, request }) => {
      await note(request);
      return guard(() => {
        const found = templates.find((t) => t.id === params.templateId);
        if (!found) return problem(404, PROBLEM_CODES.notFound);
        found.reviewedAt = "2026-12-14T08:00:00.000Z";
        found.reviewedBy = ids.person(current as string);
        return HttpResponse.json(TemplateSchema.parse(found));
      }, true);
    }),
    http.delete(`${API}/templates/:templateId`, async ({ params, request }) => {
      await note(request);
      return guard(() => {
        const found = templates.find((t) => t.id === params.templateId);
        if (!found) return problem(404, PROBLEM_CODES.notFound);
        found.archived = true;
        return new HttpResponse(null, { status: 204 });
      }, true);
    }),

    // ---- users and external associates -----------------------------------------------------------------------------
    http.get(`${API}/users`, () =>
      guard(
        () =>
          HttpResponse.json(
            UserListResponse.parse({
              users: USERS.map((u) => ({ ...person(u.id), invitePending: false })),
              externals: EXTERNALS.map((x) => person(x.id)),
            }),
          ),
        true,
      ),
    ),
    http.patch(`${API}/users/:personId`, async ({ params, request }) => {
      const body = await note(request);
      return guard(() => {
        const key = userKeyOf(String(params.personId));
        const row = USERS.find((u) => u.id === key);
        if (!row) return problem(404, PROBLEM_CODES.notFound);
        const parsed = UpdateUserRequest.safeParse(body);
        if (!parsed.success) return invalid();
        const change = parsed.data;
        if (change.isAdmin === false && row.admin === true && adminCount() < 2) return problem(409, PROBLEM_CODES.peopleLastAdmin);
        if (change.fullName !== undefined) row.name = change.fullName;
        if (change.initials !== undefined) row.ini = change.initials;
        if (change.roleTitle !== undefined && change.roleTitle !== null) row.role = change.roleTitle;
        if (change.office !== undefined && change.office !== null) row.office = change.office;
        if (change.defaultRateCents !== undefined) row.rate = change.defaultRateCents / 100;
        if (change.isAdmin !== undefined) row.admin = change.isAdmin;
        return HttpResponse.json(UserSchema.parse({ ...person(row.id), invitePending: false }));
      }, true);
    }),
    http.post(`${API}/externals`, async ({ request }) => {
      const body = await note(request);
      return guard(() => {
        const parsed = SaveExternalRequest.safeParse(body);
        if (!parsed.success) return invalid();
        const key = `x${nextExternal++}`;
        EXTERNALS.push({ id: key, name: parsed.data.fullName, role: parsed.data.roleTitle ?? "" });
        return HttpResponse.json(PersonSchema.parse(person(key)), { status: 201 });
      }, true);
    }),
    http.patch(`${API}/externals/:personId`, async ({ params, request }) => {
      const body = await note(request);
      return guard(() => {
        const row = EXTERNALS.find((x) => x.id === externalKeyOf(String(params.personId)));
        if (!row) return problem(404, PROBLEM_CODES.notFound);
        const parsed = SaveExternalRequest.safeParse(body);
        if (!parsed.success) return invalid();
        row.name = parsed.data.fullName;
        row.role = parsed.data.roleTitle ?? "";
        return HttpResponse.json(PersonSchema.parse(person(row.id)));
      }, true);
    }),

    // ---- the access log --------------------------------------------------------------------------------------------
    http.get(`${API}/audit`, ({ request }) =>
      guard(() => {
        const query = new URL(request.url).searchParams;
        const clientId = query.get("clientId");
        const actorId = query.get("actorId");
        const from = query.get("from");
        const to = query.get("to");
        const rows = auditRows
          .filter((r) => (!clientId || r.clientId === clientId) && (!actorId || r.actorPersonId === actorId))
          .filter((r) => (!from || r.at.slice(0, 10) >= from) && (!to || r.at.slice(0, 10) <= to))
          .sort((a, b) => b.at.localeCompare(a.at));
        return HttpResponse.json(AuditListResponse.parse({ entries: rows.slice(0, 100), nextCursor: null }));
      }, true),
    ),

    // ---- data-subject rights ---------------------------------------------------------------------------------------
    http.get(`${API}/clients/:clientId/export`, ({ params }) =>
      guard(() => {
        if (!CLIENTS.some((c) => ids.client(c.id) === params.clientId)) return problem(404, PROBLEM_CODES.notFound);
        return new HttpResponse(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), {
          status: 200,
          headers: { "content-type": "application/zip", "content-disposition": 'attachment; filename="client-export.zip"' },
        });
      }, true),
    ),
    http.delete(`${API}/clients/:clientId`, async ({ params, request }) => {
      const body = await note(request);
      return guard(() => {
        const client = CLIENTS.find((c) => ids.client(c.id) === params.clientId);
        if (!client) return problem(404, PROBLEM_CODES.notFound);
        const parsed = DeleteClientRequest.safeParse(body);
        if (!parsed.success || parsed.data.confirmName !== client.name) return invalid();
        CLIENTS.splice(CLIENTS.indexOf(client), 1);
        for (let i = MATTERS.length - 1; i >= 0; i -= 1) if (MATTERS[i]!.client === client.id) MATTERS.splice(i, 1);
        return new HttpResponse(null, { status: 204 });
      }, true);
    }),
    http.get(`${API}/me/export`, () =>
      guard(() =>
        HttpResponse.json(
          MyDataExport.parse({
            exportedAt: "2026-12-14T08:00:00.000Z",
            person: meResponse(current as string).person,
            auditEntries: auditRows.filter((r) => r.actorPersonId === ids.person(current as string)),
          }),
        ),
      ),
    ),
  );

  return api;
}

