import type { ModelSelectionUpdate, Tokens } from "@botsman/protocol";
import { afterEach, expect, test, vi } from "vitest";
import { BotsmanClient, type Fetch } from "../src/index.ts";

type Reply = Awaited<ReturnType<Fetch>>;

const reply = (status: number): Reply => ({ ok: status < 400, status, text: async () => JSON.stringify(status < 400 ? { ok: true } : { error: "bad_request", message: "Refused" }) });
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => vi.useRealTimers());

// A client whose requests wait for the test to answer them.
function heldClient() {
  const sent: ModelSelectionUpdate[] = [];
  const answers: ((reply: Reply) => void)[] = [];
  const fetch: Fetch = (_url, init) => {
    sent.push(JSON.parse(init!.body!) as ModelSelectionUpdate);
    return new Promise((resolve, reject) => {
      answers.push(resolve);
      init!.signal!.addEventListener("abort", () => reject(new Error("aborted")));
    });
  };
  const client = new BotsmanClient({ baseUrl: "https://bots.example.com", fetch, createSocket: () => ({ send: () => undefined, close: () => undefined }) as never, deviceName: "test" });
  return { client, sent, answers };
}

test("sends one model choice at a time, in order, also after one fails", async () => {
  const { client, sent, answers } = heldClient();
  const first = client.selectModels("script", { select: ["a"] }).catch((caught: Error) => caught.message);
  const second = client.selectModels("script", { unselect: ["a"] });
  await settled();
  expect(sent).toEqual([{ select: ["a"] }]);

  answers[0]!(reply(400));
  expect(await first).toBe("Refused");
  await settled();
  expect(sent).toEqual([{ select: ["a"] }, { unselect: ["a"] }]);

  answers[1]!(reply(200));
  expect(await second).toEqual({ ok: true });
});

test("cancels a save that hangs, then sends the next one", async () => {
  vi.useFakeTimers();
  const { client, sent } = heldClient();
  const hung = client.selectModels("script", { select: ["a"] }).catch((caught: Error) => caught.message);
  void client.selectModels("script", { unselect: ["a"] });
  await vi.advanceTimersByTimeAsync(9_000);
  expect(sent).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(await hung).toBe("Can't reach the server");
  expect(sent).toEqual([{ select: ["a"] }, { unselect: ["a"] }]);
});

test("gives up on a save that waits for a hanging token renewal, and never sends it", async () => {
  vi.useFakeTimers();
  const sent: [string, unknown][] = [];
  let answerRenewal: (reply: Reply) => void = () => undefined;
  const expiring: Tokens = { sessionId: "s", accessToken: "old", accessExpiresAt: Date.now(), refreshToken: "r", refreshExpiresAt: Date.now() + 1_000_000 };
  const fetch: Fetch = (url, init) => {
    if (init!.signal?.aborted) return Promise.reject(new Error("aborted"));
    sent.push([new URL(url).pathname, JSON.parse(init!.body!)]);
    return new Promise((resolve) => (answerRenewal = resolve));
  };
  const tokenStore = { load: async () => expiring, save: async () => undefined, clear: async () => undefined };
  const client = new BotsmanClient({ baseUrl: "https://bots.example.com", fetch, createSocket: () => ({}) as never, deviceName: "test", tokenStore });
  await client.session.restore();

  const hung = client.selectModels("script", { select: ["a"] }).catch((caught: Error) => caught.message);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(await hung).toBe("Can't reach the server");
  const next = client.selectModels("script", { unselect: ["a"] });
  answerRenewal({ ok: true, status: 200, text: async () => JSON.stringify({ ...expiring, accessToken: "new", accessExpiresAt: Date.now() + 1_000_000 }) });
  await vi.advanceTimersByTimeAsync(0);
  answerRenewal(reply(200));
  expect(await next).toEqual({ ok: true });
  expect(sent).toEqual([
    ["/api/auth/refresh", { refreshToken: "r" }],
    ["/api/providers/script/models", { unselect: ["a"] }],
  ]);
});
