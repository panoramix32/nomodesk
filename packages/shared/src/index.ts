// @nomodesk/shared — the contract between web and API (SPEC §5): zod schemas per domain, the route table and the pure
// domain functions. Deep imports (`@nomodesk/shared/routes`, `@nomodesk/shared/domain/format`) work as well.
export * from "./common.js";
export * from "./problem.js";
export * from "./idempotency.js";
export * from "./auth.js";
export * from "./people.js";
export * from "./taxonomy.js";
export * from "./clients.js";
export * from "./matters.js";
export * from "./actions.js";
export * from "./events.js";
export * from "./attachments.js";
export * from "./search.js";
export * from "./calendar.js";
export * from "./finance.js";
export * from "./admin.js";
export * from "./audit.js";
export * from "./privacy.js";
export * from "./routes.js";
export * from "./domain/index.js";
