// The keyed answers of the wave 4 mocked API do what a real API does with an Idempotency-Key: the second request under a key
// gets the stored answer and writes nothing, a dropped connection comes after the write, a refusal stores nothing, and the
// timeline read fails only between the drop and the replay. These check the fixture only (not acceptance criteria); the
// screen tests of wave 4 rely on them.
import { describe, expect, it } from "vitest";
import { ACTIONS } from "./demo-data";
import { API, ids, matterByCode } from "./demo-api";
import { installDemoApiW2 } from "./demo-api-w2";
import { KEY_FORMAT, installEmptyPractice, installKeyedApi, keyText } from "./demo-api-w4";

const quick = `${API}/actions/${ids.action(ACTIONS.find((a) => a.t.startsWith("Τελικό σχέδιο σύμβασης εκτελούντος"))!.id)}/quick-time`;
const post = (url: string, body: unknown, key?: string) =>
  fetch(url, { method: "POST", headers: { "content-type": "application/json", ...(key ? { "idempotency-key": key } : {}) }, body: JSON.stringify(body) });
const KEY = "key-0123456789abcdef";

describe("keyed api fixture", () => {
  it("answers a repeated key from the stored answer and writes once", async () => {
    const api = installDemoApiW2();
    const seen = installKeyedApi();
    const first = await (await post(quick, { minutes: 15 }, KEY)).json();
    const again = await (await post(quick, { minutes: 15 }, KEY)).json();
    await post(quick, { minutes: 15 }, `${KEY}-2`);
    expect(again).toEqual(first);
    expect(seen.quickTime.map((write) => write.outcome)).toEqual(["written", "replayed", "written"]);
    expect(seen.quickTime.every((write) => KEY_FORMAT.test(keyText(write)))).toBe(true);
    expect([...api.state.quick.values()]).toEqual([30]);
  });

  it("does not store a request without a key and says so in keyText", async () => {
    const api = installDemoApiW2();
    const seen = installKeyedApi();
    await post(quick, { minutes: 15 });
    await post(quick, { minutes: 15 });
    expect(seen.quickTime.map((write) => write.outcome)).toEqual(["written", "written"]);
    expect(keyText(seen.quickTime[0]!)).toBe("(no Idempotency-Key header)");
    expect([...api.state.quick.values()]).toEqual([30]);
  });

  it("drops the connection after the write when asked to", async () => {
    const api = installDemoApiW2();
    const seen = installKeyedApi({ dropFirstQuickTime: true });
    await expect(post(quick, { minutes: 15 }, KEY)).rejects.toThrow();
    expect([...api.state.quick.values()]).toEqual([15]);
    const retried = await post(quick, { minutes: 15 }, KEY);
    expect(retried.status).toBe(200);
    expect([...api.state.quick.values()], "the retry wrote nothing").toEqual([15]);
    expect(seen.quickTime.map((write) => write.outcome)).toEqual(["dropped", "replayed"]);
  });

  it("stores an entry, drops the connection, fails the timeline until the replay, and refuses once when asked to", async () => {
    const matterId = ids.matter(matterByCode("Φ-2026/041").id);
    const events = `${API}/matters/${matterId}/events`;
    const body = { occurredOn: "2026-12-14", note: "Σημείωση δοκιμής." };

    const api = installDemoApiW2();
    const seen = installKeyedApi({ dropFirstEvent: true });
    expect((await fetch(events)).status).toBe(200);
    await expect(post(events, body, KEY)).rejects.toThrow();
    expect((await fetch(events)).status).toBe(500);
    expect((await post(events, body, KEY)).status).toBe(201);
    expect((await fetch(events)).status).toBe(200);
    expect(api.created.events.filter((event) => event.note === body.note)).toHaveLength(1);
    expect(seen.eventCreate.map((write) => write.outcome)).toEqual(["dropped", "replayed"]);

    const refusing = installKeyedApi({ refuseFirstEvent: true });
    expect((await post(events, body, `${KEY}-2`)).status).toBe(400);
    expect((await post(events, body, `${KEY}-3`)).status).toBe(201);
    expect(refusing.eventCreate.map((write) => write.outcome)).toEqual(["refused", "written"]);
  });

  it("answers an empty practice with no category, no template and a summary that counts 0 of each", async () => {
    installDemoApiW2();
    installEmptyPractice();
    expect(await (await fetch(`${API}/categories`)).json()).toEqual({ categories: [] });
    expect(await (await fetch(`${API}/templates`)).json()).toEqual({ templates: [] });
    const summary = await (await fetch(`${API}/practice/summary`)).json();
    expect(summary.counts).toMatchObject({ categories: 0, templates: 0 });
    expect(summary.categoryNames).toEqual([]);
  });
});
