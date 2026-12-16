// The v1 data model (SPEC §3): every table, in dependency order. drizzle.config.ts points drizzle-kit here.
export { practices } from "./practices.js";
export { authAccount, authSession, authUser, authVerification } from "./auth.js";
export { people } from "./people.js";
export { categories, templateAnchors, templateSteps, templates } from "./taxonomy.js";
export { clients } from "./clients.js";
export { actions, chains, matterAnchorDates, matterCounters, matterPeople, matters } from "./matters.js";
export { attachments, eventLinks, events } from "./events.js";
export { invoices, payments } from "./finance.js";
export { calendarFeeds } from "./calendar.js";
export { idempotencyKeys } from "./idempotency.js";
export { auditLog } from "./audit.js";
export {
  actionStatuses,
  clientTypes,
  dueSources,
  eventKinds,
  eventSources,
  linkKinds,
  matterStatuses,
  offsetUnits,
  ownerModes,
  personKinds,
} from "./enums.js";
