// Builder tests of the matter page: paging, empty and archived states, the business date, kept failures and links.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import {
  API,
  ids,
  installDemoApi,
  matterByCode,
  matterPageResponse,
  problem,
  timelineResponse,
} from "../../../test/fixtures/demo-api";
import { renderRoute } from "../../../test/fixtures/route";
import { server } from "../../../test/setup/server";

vi.mock("next/navigation", async () => (await import("../../../test/fixtures/route")).navigationModule);

const OPEN = matterByCode("Φ-2026/033");
const OPEN_URL = `/matters/${ids.matter(OPEN.id)}`;

type PageBody = ReturnType<typeof matterPageResponse>;
type TimelineBody = ReturnType<typeof timelineResponse>;

function servePage(patch: (page: PageBody) => PageBody, key = OPEN.id) {
  server.use(http.get(`${API}/matters/${ids.matter(key)}`, () => HttpResponse.json(patch(matterPageResponse(key)))));
}
function serveTimeline(body: TimelineBody | ((cursor: string | null) => TimelineBody), key = OPEN.id) {
  server.use(
    http.get(`${API}/matters/${ids.matter(key)}/events`, ({ request }) => {
      const cursor = new URL(request.url).searchParams.get("cursor");
      return HttpResponse.json(typeof body === "function" ? body(cursor) : body);
    }),
  );
}
function serveToday(date: string | null) {
  server.use(
    http.get(`${API}/today`, () =>
      date === null
        ? problem(500, "internal")
        : HttpResponse.json({
            date,
            scope: "office",
            overdue: [],
            today: [],
            upcoming: [],
            logged: { events: [], myMinutes: 0, officeMinutes: 0 },
          }),
    ),
  );
}
const standaloneStep = (dueOn: string | null) => ({
  ...matterPageResponse(OPEN.id).chains[0]!.steps[3]!,
  id: ids.action("zz1"),
  chainId: null,
  position: null,
  title: "Αίτηση για αντίγραφο ληξιαρχικής πράξης",
  howNote: null,
  dueOn,
  status: "open" as const,
  doneAt: null,
  doneBy: null,
});

describe("matter page", () => {
  it("offers the older entries when the API has a next cursor and sends that cursor back unchanged", async () => {
    installDemoApi();
    const all = timelineResponse(OPEN.id).events;
    const seen: Array<string | null> = [];
    serveTimeline((cursor) => {
      seen.push(cursor);
      return cursor === null
        ? { events: all.slice(0, 2), nextCursor: "opaque/cursor==" }
        : { events: all.slice(2), nextCursor: null };
    });
    await renderRoute(OPEN_URL);
    const more = await screen.findByRole("button", { name: "Παλαιότερες εγγραφές" });
    expect(screen.queryByText(all[3]!.note)).toBeNull();
    await userEvent.click(more);
    await screen.findByText(all[4]!.note);
    expect(seen).toEqual([null, "opaque/cursor=="]);
    expect(screen.queryByRole("button", { name: "Παλαιότερες εγγραφές" })).toBeNull();
    expect(screen.getByText("Άνοιγμα φακέλου 22/09/2026")).toBeInTheDocument();
  });

  it("keeps the loaded entries and says so when the next page fails", async () => {
    installDemoApi();
    const all = timelineResponse(OPEN.id).events;
    server.use(
      http.get(`${API}/matters/${ids.matter(OPEN.id)}/events`, ({ request }) =>
        new URL(request.url).searchParams.get("cursor")
          ? problem(500, "internal")
          : HttpResponse.json({ events: all.slice(0, 2), nextCursor: "c1" }),
      ),
    );
    await renderRoute(OPEN_URL);
    await userEvent.click(await screen.findByRole("button", { name: "Παλαιότερες εγγραφές" }));
    expect(await screen.findByText("Οι παλαιότερες εγγραφές δεν φορτώθηκαν.")).toBeInTheDocument();
    expect(screen.getByText(all[0]!.note)).toBeInTheDocument();
  });

  it("shows both empty texts for a matter with no step and no entry", async () => {
    installDemoApi();
    servePage((page) => ({ ...page, chains: [], standaloneSteps: [], time: { ...page.time, eventCount: 0 } }));
    serveTimeline({ events: [], nextCursor: null });
    await renderRoute(OPEN_URL);
    expect(await screen.findByText("Κανένα ανοιχτό βήμα.")).toBeInTheDocument();
    expect(screen.getByText("Δεν υπάρχει ακόμη εγγραφή σε αυτόν τον φάκελο.")).toBeInTheDocument();
  });

  it("shows an archived matter read-only: no completion and no quick-time control", async () => {
    installDemoApi();
    servePage((page) => ({ ...page, matter: { ...page.matter, status: "archived", closedOn: "2026-06-30" } }));
    await renderRoute(OPEN_URL);
    await screen.findByText("Αρχειοθετήθηκε 30/06/2026");
    expect(screen.getByText("3 από 6 ολοκληρωμένα")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Σήμανση ως ολοκληρωμένο/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Καταγραφή \d+ λεπτών/ })).toBeNull();
  });

  it("offers completion and one-click time on an open step of an active matter", async () => {
    installDemoApi();
    await renderRoute(OPEN_URL);
    await screen.findByText("3 από 6 ολοκληρωμένα");
    expect(screen.getAllByRole("button", { name: /^Σήμανση ως ολοκληρωμένο: / }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: /^Καταγραφή 15 λεπτών: / }).length).toBeGreaterThan(0);
  });

  it("words due dates against the business date of the API", async () => {
    installDemoApi();
    serveToday("2026-12-14");
    servePage((page) => ({ ...page, standaloneSteps: [standaloneStep("2026-12-01")] }));
    await renderRoute(OPEN_URL);
    expect(await screen.findByText("εκπρόθεσμο από 01/12")).toBeInTheDocument();
    expect(screen.getByText("σήμερα")).toBeInTheDocument();
  });

  it("shows plain dates and a visible notice with a retry while the business date is unknown", async () => {
    installDemoApi();
    serveToday(null);
    servePage((page) => ({ ...page, standaloneSteps: [standaloneStep("2026-12-01")] }));
    await renderRoute(OPEN_URL);
    const notice = await screen.findByText(/Η σημερινή ημερομηνία δεν φορτώθηκε/);
    expect(screen.getByText(/01\/12\/2026/)).toBeInTheDocument();
    expect(screen.queryByText(/εκπρόθεσμο από/)).toBeNull();

    serveToday("2026-12-14");
    await userEvent.click(within(notice.parentElement as HTMLElement).getByRole("button", { name: "Δοκιμή ξανά" }));
    expect(await screen.findByText("εκπρόθεσμο από 01/12")).toBeInTheDocument();
    expect(screen.queryByText(/Η σημερινή ημερομηνία δεν φορτώθηκε/)).toBeNull();
  });

  it("keeps a failed completion on the step until it is retried or dismissed", async () => {
    installDemoApi();
    server.use(http.post(`${API}/actions/:actionId/complete`, () => problem(500, "internal")));
    await renderRoute(OPEN_URL);
    await userEvent.click(await screen.findByRole("button", { name: /^Σήμανση ως ολοκληρωμένο: Ενημέρωση πελάτη/ }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Το βήμα δεν σημειώθηκε ως ολοκληρωμένο.");
    // Still there after the refetch that follows every write.
    await waitFor(() => expect(screen.getByText("3 από 6 ολοκληρωμένα")).toBeInTheDocument());
    expect(screen.getByRole("alert")).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: "Κλείσιμο" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("gives each refused one-click time its own text and no retry", async () => {
    installDemoApi();
    const answers: Record<string, string> = {
      "matter.archived": "Ο φάκελος είναι αρχειοθετημένος και δεν δέχεται αλλαγές.",
      "action.done": "Το βήμα έχει ήδη ολοκληρωθεί.",
      "time.day-limit": "Η ημέρα έχει ήδη καταγεγραμμένο το μέγιστο χρόνο των 24 ωρών.",
    };
    for (const [code, text] of Object.entries(answers)) {
      server.use(http.post(`${API}/actions/:actionId/quick-time`, () => problem(409, code)));
      const view = await renderRoute(OPEN_URL);
      const [first] = await screen.findAllByRole("button", { name: /^Καταγραφή 15 λεπτών: / });
      await userEvent.click(first!);
      const alert = await screen.findByRole("alert");
      expect(alert, code).toHaveTextContent(text);
      expect(within(alert).queryByRole("button", { name: /Δοκιμή ξανά/ }), code).toBeNull();
      expect(within(alert).getByRole("button", { name: "Κλείσιμο" })).toBeInTheDocument();
      if (view.found) view.unmount();
    }
  });

  it("renders only http and https entry links as links", async () => {
    installDemoApi();
    const body = timelineResponse(OPEN.id);
    const link = (id: string, url: string, label: string) => ({ id: ids.event(id), url, label, kind: "other" as const });
    body.events[0]!.links = [link("l1", "https://example.test/doc", "Ασφαλές"), link("l2", "javascript:alert(1)", "Επικίνδυνο")];
    serveTimeline(body);
    await renderRoute(OPEN_URL);
    const safe = await screen.findByRole("link", { name: "Ασφαλές" });
    expect(safe).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByText("Επικίνδυνο").closest("a")).toBeNull();
  });

  it("shows the not-found text for an id the API refuses as malformed", async () => {
    installDemoApi();
    server.use(http.get(`${API}/matters/:matterId`, () => problem(400, "validation.failed")));
    await renderRoute("/matters/not-an-id");
    expect(await screen.findByText("Ο φάκελος δεν βρέθηκε.")).toBeInTheDocument();
  });

});
