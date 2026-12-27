import type { ModelSelectionUpdate } from "@botsman/protocol";
import { expect, test } from "vitest";
import { BotsmanClient, type Fetch } from "../src/index.ts";

type Reply = Awaited<ReturnType<Fetch>>;

const reply = (status: number): Reply => ({ ok: status < 400, status, text: async () => JSON.stringify(status < 400 ? { ok: true } : { error: "bad_request", message: "Refused" }) });
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

test("sends one model choice at a time, in order, also after one fails", async () => {
  const sent: ModelSelectionUpdate[] = [];
  const answers: ((reply: Reply) => void)[] = [];
  const fetch: Fetch = (_url, init) => {
    sent.push(JSON.parse(init!.body!) as ModelSelectionUpdate);
    return new Promise((resolve) => answers.push(resolve));
  };
  const client = new BotsmanClient({ baseUrl: "https://bots.example.com", fetch, createSocket: () => ({ send: () => undefined, close: () => undefined }) as never, deviceName: "test" });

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
