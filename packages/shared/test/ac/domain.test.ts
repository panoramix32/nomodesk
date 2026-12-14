// Wave 0 acceptance tests of the pure domain functions in @nomodesk/shared (SPEC 4.3 to 4.5, 4.7, 10).
// Dates are civil dates written YYYY-MM-DD (SPEC 5); the acceptance rows write them dd/mm/yyyy.
import { describe, expect, it, vi } from "vitest";
import {
  EventLinkInput,
  addOffset,
  dropboxUrl,
  eventAmountCents,
  formatMatterCode,
  instantiateTemplate,
  moveStep,
  normalizeGreek,
  rollToWorkingDay,
  todayInAthens,
} from "@nomodesk/shared";

const NP = "00000000-0000-4000-8000-0000000000a1";
const KATERINA = "00000000-0000-4000-8000-0000000000a2";
const DEATH_DATE = "Ημερομηνία θανάτου";

describe("AC-DOM-1: rollToWorkingDay", () => {
  it("AC-DOM-1: moves Saturday and Sunday to Monday and leaves Friday alone", () => {
    const cases: Array<[string, string]> = [
      ["2026-12-19", "2026-12-21"], // Saturday
      ["2026-12-20", "2026-12-21"], // Sunday
      ["2026-12-18", "2026-12-18"], // Friday
    ];
    for (const [input, expected] of cases) {
      expect(rollToWorkingDay(input), input).toBe(expected);
    }
  });
});

describe("AC-DOM-2: instantiateTemplate with the seeded template", () => {
  it("AC-DOM-2: Εξώδικη καταγγελία σύμβασης gives four dated steps with the right owners", () => {
    const template = {
      anchors: [],
      steps: [
        { position: 1, title: "Α", offsetValue: 5, offsetUnit: "days", ownerMode: "lead", isDeadline: false },
        { position: 2, title: "Β", offsetValue: 10, offsetUnit: "days", ownerMode: "lead", isDeadline: false },
        {
          position: 3,
          title: "Γ",
          offsetValue: 14,
          offsetUnit: "days",
          ownerMode: "person",
          ownerPersonId: KATERINA,
          isDeadline: false,
        },
        { position: 4, title: "Δ", offsetValue: 30, offsetUnit: "days", ownerMode: "lead", isDeadline: false },
      ],
    } as const;
    const steps = instantiateTemplate(template, { openedOn: "2026-12-14", leadPersonId: NP, anchorDates: {} });
    expect(steps).toHaveLength(4);
    expect(steps.map((s) => s.dueOn)).toEqual(["2026-12-21", "2026-12-24", "2026-12-28", "2027-01-13"]);
    expect(steps.map((s) => s.ownerPersonId)).toEqual([NP, NP, KATERINA, NP]);
  });
});

// One template for the named-date rows: an ordinary step on the opening date and a deadline on "Ημερομηνία θανάτου".
const deathTemplate = {
  anchors: [{ id: "00000000-0000-4000-8000-0000000000c1", label: DEATH_DATE }],
  steps: [
    { position: 1, title: "Ανοιγμα", offsetValue: 5, offsetUnit: "days", ownerMode: "lead", isDeadline: false },
    {
      position: 2,
      title: "Δήλωση φόρου κληρονομιάς",
      anchorId: "00000000-0000-4000-8000-0000000000c1",
      anchorLabel: DEATH_DATE,
      offsetValue: 6,
      offsetUnit: "months",
      ownerMode: "lead",
      isDeadline: true,
    },
  ],
} as const;

describe("AC-DOM-3: a deadline anchored to a named date", () => {
  it("AC-DOM-3: 17/07/2026 plus 6 months is Sunday 17/01/2027 and is not moved to Monday", () => {
    const steps = instantiateTemplate(deathTemplate, {
      openedOn: "2026-12-14",
      leadPersonId: NP,
      anchorDates: { [DEATH_DATE]: "2026-07-17" },
    });
    const deadline = steps.find((s) => s.isDeadline);
    expect(deadline?.dueOn).toBe("2027-01-17");
    expect(new Date("2027-01-17T12:00:00Z").getUTCDay()).toBe(0); // a Sunday, so a roll would have been visible
  });
});

describe("AC-DOM-4: a named date left empty", () => {
  it("AC-DOM-4: the step gets a null due date and the anchor label; opening-date steps keep their dates", () => {
    for (const anchorDates of [{}, { [DEATH_DATE]: null }]) {
      const steps = instantiateTemplate(deathTemplate, { openedOn: "2026-12-14", leadPersonId: NP, anchorDates });
      const anchored = steps.find((s) => s.title === "Δήλωση φόρου κληρονομιάς");
      const ordinary = steps.find((s) => s.title === "Ανοιγμα");
      expect(anchored?.dueOn, JSON.stringify(anchorDates)).toBeNull();
      expect(anchored?.anchorLabel).toBe(DEATH_DATE);
      expect(ordinary?.dueOn).toBe("2026-12-21");
    }
  });
});

describe("AC-DOM-5: adding months clamps to the last day", () => {
  it("AC-DOM-5: 31/08/2026 plus 6 months is 28/02/2027", () => {
    expect(addOffset("2026-08-31", 6, "months")).toBe("2027-02-28");
    // The same computation through a template deadline (28/02/2027 is a Sunday, so a deadline keeps it).
    const steps = instantiateTemplate(
      {
        anchors: [],
        steps: [{ title: "Προθεσμία", offsetValue: 6, offsetUnit: "months", ownerMode: "lead", isDeadline: true }],
      },
      { openedOn: "2026-08-31", leadPersonId: NP, anchorDates: {} },
    );
    expect(steps[0]?.dueOn).toBe("2027-02-28");
  });
});

describe("AC-DOM-6 and AC-DOM-7: moveStep", () => {
  it("AC-DOM-6: moving B up between two ordinary steps exchanges positions and dates", () => {
    const steps = [
      { id: "A", position: 3, dueOn: "2026-12-21", isDeadline: false },
      { id: "B", position: 4, dueOn: "2026-12-28", isDeadline: false },
    ];
    const moved = moveStep(steps, 1, -1);
    const b = moved.find((s) => s.id === "B");
    const a = moved.find((s) => s.id === "A");
    expect(b).toMatchObject({ position: 3, dueOn: "2026-12-21" });
    expect(a).toMatchObject({ position: 4, dueOn: "2026-12-28" });
  });

  it("AC-DOM-7: moving A down past a Προθεσμία step exchanges positions only; both keep their dates", () => {
    const steps = [
      { id: "A", position: 2, dueOn: "2026-12-21", isDeadline: false },
      { id: "D", position: 3, dueOn: "2027-01-04", isDeadline: true },
    ];
    const moved = moveStep(steps, 0, 1);
    const d = moved.find((s) => s.id === "D");
    const a = moved.find((s) => s.id === "A");
    expect(d).toMatchObject({ position: 2, dueOn: "2027-01-04" });
    expect(a).toMatchObject({ position: 3, dueOn: "2026-12-21" });
  });
});

describe("AC-DOM-8: normalizeGreek", () => {
  it("AC-DOM-8: accent-, case- and final-sigma-insensitive queries are substrings of the normalised name", () => {
    const name = normalizeGreek("Κωνσταντίνος Ραφαηλίδης");
    for (const query of ["ραφαηλιδησ", "ΡΑΦΑΗΛΙΔΗΣ", "Ραφαηλίδης"]) {
      expect(name.includes(normalizeGreek(query)), query).toBe(true);
    }
  });
});

describe("AC-DOM-9: formatMatterCode", () => {
  it("AC-DOM-9: pads the sequence to three digits", () => {
    expect(formatMatterCode(2026, 67)).toBe("Φ-2026/067");
    expect(formatMatterCode(2027, 1)).toBe("Φ-2027/001");
  });
});

describe("AC-DOM-10: todayInAthens", () => {
  it("AC-DOM-10: 22:30 UTC on 14 December is 15 December in Athens whatever the process time zone", () => {
    vi.stubEnv("TZ", "America/New_York");
    try {
      const instant = new Date("2026-12-14T22:30:00Z");
      // Precondition: the process really runs in New York (17:30 local), otherwise this test proves nothing.
      expect(instant.getHours()).toBe(17);
      expect(todayInAthens(instant)).toBe("2026-12-15");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("AC-DOM-11: eventAmountCents", () => {
  it("AC-DOM-11: rounds half up to whole cents", () => {
    expect(eventAmountCents(20, 11_000)).toBe(3_667);
    expect(eventAmountCents(75, 6_000)).toBe(7_500);
  });
});

describe("AC-DOM-12: dropboxUrl", () => {
  it("AC-DOM-12: a path opens under dropbox.com/home percent-encoded; a full URL is returned unchanged", () => {
    const path = "Πελάτες/ΒΟΡΤΥΠ";
    const url = dropboxUrl(path);
    const prefix = "https://www.dropbox.com/home/";
    expect(url.startsWith(prefix)).toBe(true);
    const rest = url.slice(prefix.length);
    expect(rest).toMatch(/^[\x21-\x7e]+$/); // ASCII only: every Greek letter is percent-encoded
    expect(rest).toContain("%CE%A0"); // Π
    expect(decodeURIComponent(rest)).toBe(path);
    expect(dropboxUrl("https://www.dropbox.com/scl/fo/abc")).toBe("https://www.dropbox.com/scl/fo/abc");
  });
});

describe("AC-DOM-13: EventLinkInput", () => {
  it("AC-DOM-13: accepts https Dropbox and message links, rejects javascript, data and over-long URLs", () => {
    const tooLong = "https://example.org/" + "a".repeat(2_049 - "https://example.org/".length);
    expect(tooLong).toHaveLength(2_049);
    const cases: Array<[string, boolean]> = [
      ["https://www.dropbox.com/s/x", true],
      ["message://%3Cabc@mail%3E", true],
      ["javascript:alert(1)", false],
      ["data:text/html,x", false],
      [tooLong, false],
    ];
    for (const [url, accepted] of cases) {
      expect(EventLinkInput.safeParse(url).success, `bare ${url.slice(0, 40)}`).toBe(accepted);
      expect(EventLinkInput.safeParse({ url }).success, `object ${url.slice(0, 40)}`).toBe(accepted);
    }
  });
});
