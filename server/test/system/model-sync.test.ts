import type { ModelList } from "@botsman/protocol";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FetchModelList } from "../../src/providers/published-models.ts";
import { SCRIPT_MODEL_REF, setUpServer, startTestServer, type TestServer } from "../helpers.ts";

// What pi.dev answers for Anthropic: Pi's built-in list without the models a test removed.
const removed = new Set<string>();
const fetchModelList: FetchModelList = async (provider) => ({ models: provider.getModels().filter((model) => !removed.has(model.id)), etag: null });

describe("a model the sync removes", () => {
  let server: TestServer;
  let botId: string;
  let modelId: string;

  const models = async () => (await server.client.request<ModelList>("GET", "/api/models")).models.filter((model) => model.provider === "anthropic").map((model) => model.id);

  beforeAll(async () => {
    server = await startTestServer(undefined, { fetchModelList });
    botId = await setUpServer(server);
    await server.client.saveKey("anthropic", "sk-ant-test");
    modelId = (await models())[0]!;
    await server.client.request("PATCH", `/api/bots/${botId}/chat/settings`, { model: { provider: "anthropic", modelId } });
    removed.add(modelId);
    await server.botsman.services.modelSync.sync();
  });

  afterAll(async () => {
    await server?.botsman.stop();
    server?.root.cleanup();
  });

  it("leaves the models the apps list, and can't be chosen", async () => {
    expect(await models()).not.toContain(modelId);
    expect((await server.client.raw("PATCH", "/api/providers/anthropic/models", { select: [modelId] })).status).toBe(400);
  });

  it("stops the chat with the reason, until the owner chooses another", async () => {
    await expect(server.client.send(botId, "hello")).rejects.toMatchObject({ status: 409, message: expect.stringContaining(`${modelId} is no longer available. Choose another model.`) });
    await runsRoutine("failed", `${modelId} is no longer available. Choose another model.`);

    await server.client.request("PATCH", `/api/bots/${botId}/chat/settings`, { model: SCRIPT_MODEL_REF });
    await server.client.send(botId, "hello");
    await vi.waitFor(async () => expect((await server.client.chat(botId)).messages.at(-1)).toMatchObject({ type: "assistant", text: "echo: hello" }), { timeout: 15_000 });
    await runsRoutine("succeeded", null);
  });

  // Runs a routine of the bot and checks how the run ended.
  async function runsRoutine(outcome: string, error: string | null): Promise<void> {
    const routine = await server.client.createRoutine({ botId, name: "Brief", prompt: "hi", schedule: { kind: "daily", time: "07:00" }, timeZone: "UTC" });
    await server.client.runRoutine(routine.id);
    await vi.waitFor(async () => expect((await server.client.routineRuns(routine.id)).runs[0]).toMatchObject({ outcome, error }), { timeout: 15_000 });
    await server.client.deleteRoutine(routine.id);
  }
});
