// The mocked API of the office screens answers what SPEC section 9 and the acceptance rows say it must: the finance figures,
// the calendar of 14/12/2026, a receipt, the feed lifecycle, the links and files of an entry, the business date and the next
// step on the lookup's client rows. These check the fixtures only (not acceptance criteria); the screen tests rely on them.
import { describe, expect, it } from "vitest";
import { API, installDemoApi, ids } from "./demo-api";
import { installDemoApiW2 } from "./demo-api-w2";
import { ENTRY_LINK, FEED_URL, installOfficeApi } from "./demo-api-w3-office";

const get = async (path: string) => (await fetch(`${API}${path}`)).json() as Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const send = (method: string, path: string, body?: unknown) =>
  fetch(`${API}${path}`, { method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });

describe("office fixture", () => {
  it("serves the finance statement of SPEC section 9 and changes it with a payment", async () => {
    const api = installOfficeApi();
    const before = await get("/finance/statement");
    expect(before.month).toBe("2026-12");
    expect(before.current).toEqual({ billableMinutes: 1190, billableAmountCents: 230_917, nonBillableMinutes: 0, receiptsCents: 584_400, outstandingGrossCents: 764_720 });
    expect(before.ledger.totals.map((t: { billableMinutes: number }) => t.billableMinutes)).toEqual([70, 695, 1190]);
    expect(before.ledger.totals.map((t: { billableAmountCents: number }) => t.billableAmountCents)).toEqual([7000, 164_417, 230_917]);
    const vortyp = before.ledger.clients.find((c: { clientShortName: string }) => c.clientShortName === "ΒΟΡΤΥΠ");
    expect(vortyp.months[2]).toEqual({ month: "2026-12", billableMinutes: 335, billableAmountCents: 67_167 });
    expect(vortyp.invoices.map((i: { externalNumber: string }) => i.externalNumber).sort()).toEqual(["Α-0392", "Α-0398"]);
    expect(before.receipts.map((r: { cents: number }) => r.cents)).toEqual([979_600, 421_600, 1_134_600, 1_357_800, 508_400, 584_400]);
    expect(before.receipts.map((r: { partial: boolean }) => r.partial)).toEqual([false, false, false, false, false, true]);

    const invoice = api.invoices().find((i) => i.externalNumber === "Α-0407");
    expect((await send("POST", `/invoices/${invoice?.id}/payments`, { receivedOn: "2026-12-14", amountCents: 99_300 })).status).toBe(400);
    expect((await send("POST", `/invoices/${invoice?.id}/payments`, { receivedOn: "2026-12-14", amountCents: 99_200 })).status).toBe(200);
    const after = await get("/finance/statement");
    expect(after.current.receiptsCents).toBe(683_600);
    expect(after.current.outstandingGrossCents).toBe(665_520);
    expect(api.invoices().find((i) => i.externalNumber === "Α-0407")?.status).toBe("paid");
  });

  it("records an invoice and refuses a number that exists", async () => {
    installOfficeApi();
    const body = { clientId: ids.client("c2"), externalNumber: "Α-0408", issuedOn: "2026-12-14", netCents: 120_000 };
    const created = await send("POST", "/invoices", body);
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({ externalNumber: "Α-0408", grossCents: 148_800, status: "unpaid" });
    expect((await send("POST", "/invoices", body)).status).toBe(409);
    expect((await send("POST", "/invoices", { ...body, externalNumber: "Α-0409", netCents: 0 })).status).toBe(400);
  });

  it("serves the calendar of the reference day and refuses a range of 63 days", async () => {
    installOfficeApi();
    const december = await get("/calendar?from=2026-12-01&to=2026-12-31");
    const day = (date: string) => december.days.find((d: { date: string }) => d.date === date);
    expect(december.days).toHaveLength(31);
    expect(day("2026-12-14").steps).toHaveLength(6);
    expect(day("2026-12-14").events).toHaveLength(2);
    expect(day("2026-12-16").steps).toHaveLength(3);
    expect((await fetch(`${API}/calendar?from=2026-12-01&to=2027-02-01`)).status).toBe(400);
  });

  it("keeps one feed per user: create, status without the URL, revoke", async () => {
    const api = installOfficeApi();
    expect(await get("/me/calendar-feed")).toEqual({ active: false, createdAt: null, lastUsedAt: null });
    const created = await send("POST", "/me/calendar-feed");
    expect(created.status).toBe(201);
    expect((await created.json()).url).toBe(FEED_URL);
    const status = await get("/me/calendar-feed");
    expect(status.active).toBe(true);
    expect(JSON.stringify(status)).not.toContain("tok-");
    expect((await send("DELETE", "/me/calendar-feed")).status).toBe(204);
    expect(api.feedActive()).toBe(false);
  });

  it("keeps the links of an entry across an edit, removes one file, and refuses a colleague", async () => {
    const api = installOfficeApi();
    const { eventId, matterId } = api.seedEntry();
    const read = async () => (await get(`/matters/${matterId}/events`)).events.find((e: { id: string }) => e.id === eventId);
    const entry = await read();
    expect(entry.links.map((l: { url: string }) => l.url)).toEqual([ENTRY_LINK]);
    expect(entry.attachments.map((a: { fileName: string }) => a.fileName)).toEqual(["ektesi.pdf", "apofasi.pdf"]);

    const edited = await send("PATCH", `/events/${eventId}`, { links: ["https://www.dropbox.com/s/def/apofasi.pdf"] });
    expect(edited.status).toBe(200);
    expect((await read()).links.map((l: { url: string }) => l.url)).toEqual(["https://www.dropbox.com/s/def/apofasi.pdf"]);
    const noteOnly = await send("PATCH", `/events/${eventId}`, { note: "Άλλο κείμενο." });
    expect(noteOnly.status).toBe(200);
    expect((await read()).links).toHaveLength(1);

    api.removalFails = true;
    expect((await send("DELETE", `/attachments/${entry.attachments[0].id}`)).status).toBe(500);
    api.removalFails = false;
    expect((await send("DELETE", `/attachments/${entry.attachments[0].id}`)).status).toBe(204);
    expect((await send("DELETE", `/attachments/${entry.attachments[0].id}`)).status).toBe(404);
    expect((await read()).attachments.map((a: { fileName: string }) => a.fileName)).toEqual(["apofasi.pdf"]);

    api.setUser("TL");
    expect((await send("PATCH", `/events/${eventId}`, { note: "Δεν επιτρέπεται." })).status).toBe(403);
  });

  it("answers the business date from both frozen fixtures and gives the lookup's client rows their next step", async () => {
    installDemoApi();
    expect(await get("/business-date")).toEqual({ businessDate: "2026-12-14" });

    installDemoApiW2();
    expect(await get("/business-date")).toEqual({ businessDate: "2026-12-14" });
    const found = await get("/lookup?q=%CE%B2%CE%BF%CF%81");
    const vortyp = found.clients.find((c: { shortName: string }) => c.shortName === "ΒΟΡΤΥΠ");
    expect(vortyp.nextStep).toMatchObject({ matterCode: "Φ-2026/041", dueOn: "2026-12-11" });
    const tsolakis = (await get("/lookup?q=%CF%84%CF%83%CE%BF%CE%BB%CE%AC%CE%BA%CE%B7%CF%82")).clients.find((c: { shortName: string }) => c.shortName === "Τσολάκης");
    expect(tsolakis.nextStep).toBeNull();
  });
});
