import { describe, expect, it } from "vitest";
import { addDays, eventAmountCents, grossCents, minutesBetween } from "@nomodesk/shared";
import { SEED_CLIENTS } from "./data/clients.js";
import { SEED_EVENTS } from "./data/events.js";
import { SEED_INVOICES } from "./data/finance.js";
import { SEED_MATTERS } from "./data/matters.js";
import { SEED_EXTERNALS, SEED_USERS } from "./data/people.js";
import { SEED_STEPS } from "./data/steps.js";
import { SEED_CATEGORIES, SEED_TEMPLATES } from "./data/taxonomy.js";
import { SEED_UPLOADS } from "./data/uploads.js";
import { PROTOTYPE_TODAY, shiftDate } from "./dates.js";

const personKeys = new Set([...SEED_USERS, ...SEED_EXTERNALS].map((p) => p.key));
const userKeys = new Set(SEED_USERS.map((u) => u.key));
const matterKeys = new Set(SEED_MATTERS.map((m) => m.key));

describe("seed data volumes", () => {
  it("holds the content of the prototype", () => {
    expect(SEED_USERS).toHaveLength(6);
    expect(SEED_USERS.filter((u) => u.isAdmin).map((u) => u.fullName)).toEqual(["Μαρία Θεοδωρίδου"]);
    expect(SEED_EXTERNALS).toHaveLength(5);
    expect(SEED_CATEGORIES).toHaveLength(13);
    expect(new Set(SEED_CATEGORIES.map((c) => c.groupName)).size).toBe(5);
    expect(SEED_TEMPLATES).toHaveLength(9);
    expect(SEED_TEMPLATES.reduce((n, t) => n + t.steps.length, 0)).toBe(39);
    expect(SEED_CLIENTS).toHaveLength(11);
    expect(SEED_MATTERS).toHaveLength(18);
    expect(SEED_MATTERS.filter((m) => m.status === "active")).toHaveLength(13);
    expect(SEED_EVENTS).toHaveLength(37);
    expect(SEED_STEPS).toHaveLength(33);
    expect(SEED_STEPS.filter((s) => s.done)).toHaveLength(3);
    expect(SEED_EVENTS.flatMap((e) => e.files).filter((f) => f.dropbox)).toHaveLength(16);
    expect(SEED_UPLOADS).toHaveLength(10);
  });

  it("names an uploaded file for every non-Dropbox file of the timeline, on the event that holds it", () => {
    const fromEvents = SEED_EVENTS.flatMap((e) => e.files.filter((f) => !f.dropbox).map((f) => ({ eventKey: e.key, fileName: f.name })));
    expect(SEED_UPLOADS).toEqual(fromEvents);
  });

  it("refers only to people, matters and templates that exist", () => {
    const templateKeys = new Set(SEED_TEMPLATES.map((t) => t.key));
    const categoryKeys = new Set(SEED_CATEGORIES.map((c) => c.key));
    const clientKeys = new Set(SEED_CLIENTS.map((c) => c.key));
    for (const m of SEED_MATTERS) {
      expect(clientKeys.has(m.clientKey), m.key).toBe(true);
      expect(categoryKeys.has(m.categoryKey), m.key).toBe(true);
      expect(m.templateKey === null || templateKeys.has(m.templateKey), m.key).toBe(true);
      expect(userKeys.has(m.leadKey), m.key).toBe(true);
      expect(m.peopleKeys).toContain(m.leadKey);
      for (const p of m.peopleKeys) expect(personKeys.has(p), `${m.key} ${p}`).toBe(true);
    }
    for (const e of SEED_EVENTS) {
      expect(matterKeys.has(e.matterKey), e.key).toBe(true);
      expect(personKeys.has(e.authorKey), e.key).toBe(true);
    }
    for (const s of SEED_STEPS) {
      expect(matterKeys.has(s.matterKey), s.key).toBe(true);
      expect(userKeys.has(s.ownerKey), s.key).toBe(true);
    }
    for (const t of SEED_TEMPLATES) for (const s of t.steps) expect(s.ownerKey === "lead" || userKeys.has(s.ownerKey)).toBe(true);
  });

  it("uses tax numbers that fail the real Greek checksum, and nine digits or none", () => {
    const valid = (afm: string): boolean => {
      const sum = [...afm.slice(0, 8)].reduce((acc, digit, i) => acc + Number(digit) * 2 ** (8 - i), 0);
      return (sum % 11) % 10 === Number(afm[8]);
    };
    for (const client of SEED_CLIENTS) {
      if (client.taxId === null) continue;
      expect(client.taxId, client.key).toMatch(/^\d{9}$/);
      expect(valid(client.taxId), `${client.key} must not be a real tax number`).toBe(false);
    }
    expect(SEED_CLIENTS.filter((c) => c.taxId === null).map((c) => c.shortName)).toEqual(["Nordwind"]);
  });

  it("uses reserved example domains for every email address", () => {
    for (const email of [...SEED_USERS.map((u) => u.email), ...SEED_CLIENTS.map((c) => c.email)]) {
      expect(email, email).toMatch(/\.example$/);
    }
  });
});

describe("seed data relative dates", () => {
  const open = SEED_STEPS.filter((s) => !s.done && SEED_MATTERS.find((m) => m.key === s.matterKey)?.status === "active");

  it("shows 2 overdue, 6 due today and 11 in the next four days on any seed day", () => {
    for (const today of ["2026-12-14", "2027-02-03", "2027-12-31", "2028-02-29", "2029-03-01"]) {
      const due = open.map((s) => shiftDate(today, s.dueOn));
      expect({
        day: today,
        overdue: due.filter((d) => d < today).length,
        today: due.filter((d) => d === today).length,
        upcoming: due.filter((d) => d > today && d <= addDays(today, 4)).length,
      }).toEqual({ day: today, overdue: 2, today: 6, upcoming: 11 });
    }
    expect(open).toHaveLength(30);
  });

  it("never dates an event after the seed day, nor a matter's close before its opening", () => {
    for (const e of SEED_EVENTS) expect(e.occurredOn <= PROTOTYPE_TODAY, e.key).toBe(true);
    for (const m of SEED_MATTERS) if (m.closedOn) expect(m.closedOn >= m.openedOn, m.key).toBe(true);
  });
});

describe("seed data figures", () => {
  it("gives Φ-2026/041 six events and 530 billable minutes", () => {
    const events = SEED_EVENTS.filter((e) => e.matterKey === "m1");
    expect(events).toHaveLength(6);
    const billable = events
      .filter((e) => userKeys.has(e.authorKey) && e.billable)
      .reduce((n, e) => n + (e.startTime && e.endTime ? minutesBetween(e.startTime, e.endTime) : 0), 0);
    expect(billable).toBe(530);
  });

  it("gives December 19 h 50 min of billable time worth 2 309,17 € on the reference day", () => {
    const rate = new Map(SEED_USERS.map((u) => [u.key, u.rateCents]));
    const matterRate = new Map(SEED_MATTERS.map((m) => [m.key, m.rateCents]));
    const december = SEED_EVENTS.filter((e) => e.occurredOn.startsWith("2026-12") && userKeys.has(e.authorKey) && e.billable);
    const minutes = december.reduce((n, e) => n + minutesBetween(e.startTime as string, e.endTime as string), 0);
    const amount = december.reduce(
      (n, e) => n + eventAmountCents(minutesBetween(e.startTime as string, e.endTime as string), matterRate.get(e.matterKey) ?? (rate.get(e.authorKey) as number)),
      0,
    );
    expect(minutes).toBe(19 * 60 + 50);
    expect(amount).toBe(230_917);
  });

  it("gives December receipts of 5 844,00 € and 7 647,20 € outstanding, and receipts in six months", () => {
    const received = SEED_INVOICES.flatMap((i) => i.payments);
    expect(received.filter((p) => p.receivedOn.startsWith("2026-12")).reduce((n, p) => n + p.amountCents, 0)).toBe(584_400);
    const outstanding = SEED_INVOICES.reduce(
      (n, i) => n + grossCents(i.netCents, 2400) - i.payments.reduce((m, p) => m + p.amountCents, 0),
      0,
    );
    expect(outstanding).toBe(764_720);
    expect(new Set(received.map((p) => p.receivedOn.slice(0, 7)))).toEqual(
      new Set(["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]),
    );
    expect(SEED_INVOICES.map((i) => i.number)).toEqual(
      expect.arrayContaining(["Α-0405", "Α-0352", "Α-0358", "Α-0364", "Α-0371"]),
    );
    const partly = SEED_INVOICES.find((i) => i.number === "Α-0405");
    expect(partly?.payments).toEqual([{ receivedOn: "2026-12-11", amountCents: 200_000 }]);
  });

  it("gives Φ-2026/045 a rate override of 180 € and no other matter one", () => {
    expect(SEED_MATTERS.filter((m) => m.rateCents !== null).map((m) => [m.prototypeCode, m.rateCents])).toEqual([["Φ-2026/045", 18_000]]);
  });

  it("anchors the myPROPERTY step of the inheritance template to the date of death with +6 months", () => {
    const template = SEED_TEMPLATES.find((t) => t.name === "Αποδοχή κληρονομιάς");
    expect(template?.anchors).toEqual(["Ημερομηνία θανάτου"]);
    const step = template?.steps.find((s) => s.title === "Δήλωση φόρου κληρονομιάς (myPROPERTY)");
    expect(step).toMatchObject({ anchorLabel: "Ημερομηνία θανάτου", offsetValue: 6, offsetUnit: "months", deadline: true });
  });
});
