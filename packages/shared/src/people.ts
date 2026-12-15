// People (users and external associates), the practice and its ready-screen summary (SPEC §3, §5).
import { z } from "zod";
import { Cents, Id, PersonKind } from "./common.js";

export const PracticeSchema = z.object({
  id: Id,
  name: z.string(),
  timezone: z.string(),
});
export type Practice = z.infer<typeof PracticeSchema>;

export const PersonSchema = z.object({
  id: Id,
  kind: PersonKind,
  fullName: z.string(),
  initials: z.string(),
  roleTitle: z.string().nullable(),
  office: z.string().nullable(),
  email: z.string().nullable(),
  defaultRateCents: Cents,
  isAdmin: z.boolean(),
  active: z.boolean(),
});
export type Person = z.infer<typeof PersonSchema>;

/** Active users and external associates: the owner, author and people pickers. Inactive people are not offered. */
export const PeopleListResponse = z.object({
  people: z.array(PersonSchema),
});
export type PeopleListResponse = z.infer<typeof PeopleListResponse>;

/** Counts for the first-login screen "Το γραφείο σας είναι στημένο". */
export const PracticeSummaryResponse = z.object({
  practice: PracticeSchema,
  counts: z.object({
    categories: z.number().int().min(0),
    templates: z.number().int().min(0),
    matters: z.number().int().min(0),
    clients: z.number().int().min(0),
    /** Active and archived matters; their sum is `matters`. */
    activeMatters: z.number().int().min(0),
    archivedMatters: z.number().int().min(0),
  }),
  /** Names of the categories that are not archived, in the order of `GET /categories` (length = counts.categories). */
  categoryNames: z.array(z.string()),
  /** Names of the templates that are not archived, in the order of `GET /templates` (length = counts.templates). */
  templateNames: z.array(z.string()),
});
export type PracticeSummaryResponse = z.infer<typeof PracticeSummaryResponse>;
