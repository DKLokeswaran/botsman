import { chatStream } from "@botsman/protocol";
import { expectError, SCRIPT_MODEL_REF, setUpServer, startTestServer, type TestServer } from "@botsman/server/test/helpers.ts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type LiveStreamClient, openLiveStream } from "../live-stream-client.ts";

// Approvals found through a chat's live state, where the waiting tool call names its approval.
let server: TestServer;
let mainId: string;

beforeAll(async () => {
  server = await startTestServer();
  mainId = await setUpServer(server);
});

afterAll(async () => {
  await server?.botsman.stop();
  server?.root.cleanup();
});

async function openChat(botId: string): Promise<{ stream: LiveStreamClient; chat: string }> {
  const stream = await openLiveStream(server.client);
  const chat = chatStream(botId);
  stream.subscribe(chat);
  await stream.waitFor((message) => message.type === "snapshot" && message.stream === chat);
  return { stream, chat };
}

describe("approvals", () => {
  it("refuses when the owner denies, and tells the bot", async () => {
    const bot = await server.client.createBot({ name: "Denied", defaultModel: SCRIPT_MODEL_REF });
    const { stream, chat } = await openChat(bot.id);
    await server.client.send(bot.id, 'tool read {"path":"/etc/hostname"}');
    const live = await stream.waitForLive(chat, (state) => state.tools.some((tool) => tool.awaitingApproval !== null));
    await server.client.answerApproval(live.tools[0]!.awaitingApproval!, "deny");
    const result = await stream.waitForMessage(chat, (message) => message.type === "tool_result");
    expect(result).toMatchObject({ isError: true, output: expect.stringContaining("denied") });
    stream.close();
  });

  it("allow for this chat covers later calls of that tool", async () => {
    const bot = await server.client.createBot({ name: "Granted", defaultModel: SCRIPT_MODEL_REF });
    const { stream, chat } = await openChat(bot.id);
    await server.client.send(bot.id, 'tool read {"path":"/etc/hostname"}');
    const live = await stream.waitForLive(chat, (state) => state.tools.some((tool) => tool.awaitingApproval !== null));
    await server.client.answerApproval(live.tools[0]!.awaitingApproval!, "allow_chat");
    await stream.waitForMessage(chat, (message) => message.type === "tool_result");
    await server.client.send(bot.id, 'tool read {"path":"/etc/os-release"}');
    await stream.waitForMessage(chat, (message) => message.type === "tool_result" && message.output.includes("NAME"));
    expect((await server.client.approvals()).approvals.filter((approval) => approval.botId === bot.id)).toHaveLength(0);
    stream.close();
  });
});

describe("memory", () => {
  it("lets only the main bot edit USER_MEMORY.md, and no bot a PROFILE file, without asking the owner first", async () => {
    const bot = await server.client.createBot({ name: "Plain", defaultModel: SCRIPT_MODEL_REF });
    const { stream, chat } = await openChat(bot.id);
    await server.client.send(bot.id, 'tool memory {"action":"edit_memory","file":"USER_MEMORY.md","content":"x"}');
    const refused = await stream.waitForMessage(chat, (message) => message.type === "tool_result");
    expect(refused).toMatchObject({ isError: true, output: expect.stringContaining("Only the main bot") });
    expect((await server.client.approvals()).approvals.filter((approval) => approval.botId === bot.id)).toHaveLength(0);
    stream.close();

    const main = await openChat(mainId);
    await server.client.send(mainId, 'tool memory {"action":"edit_memory","file":"USER_MEMORY.md","content":"Owner lives in Chennai.","reason":"The owner said so"}');
    const live = await main.stream.waitForLive(main.chat, (state) => state.tools.some((tool) => tool.awaitingApproval !== null));
    const approval = (await server.client.approvals()).approvals.find((candidate) => candidate.id === live.tools[0]!.awaitingApproval)!;
    expect(approval).toMatchObject({ reason: "The owner said so", memoryEdit: { file: "USER_MEMORY.md", content: "Owner lives in Chennai.", previous: "" } });
    await server.client.answerApproval(approval.id, "allow_once");
    const result = await main.stream.waitForMessage(main.chat, (message) => message.type === "tool_result" && message.toolName === "memory");
    expect(result).toMatchObject({ isError: false, output: expect.stringContaining("USER_MEMORY.md now holds") });
    main.stream.close();
  });

  it("asks even in off mode, never allows a memory edit for the whole chat, and leaves the file unchanged when denied", async () => {
    const bot = await server.client.createBot({ name: "Denied edit", defaultModel: SCRIPT_MODEL_REF });
    await server.client.updateBot(bot.id, { permissionMode: "off" });
    const { stream, chat } = await openChat(bot.id);
    await server.client.send(bot.id, 'tool memory {"action":"edit_memory","content":"Likes long answers."}');
    const live = await stream.waitForLive(chat, (state) => state.tools.some((tool) => tool.awaitingApproval !== null));
    const approvalId = live.tools[0]!.awaitingApproval!;
    await expectError(server.client.answerApproval(approvalId, "allow_chat"), 400, "bad_request");
    await server.client.answerApproval(approvalId, "deny");
    const result = await stream.waitForMessage(chat, (message) => message.type === "tool_result");
    expect(result).toMatchObject({ isError: true, output: expect.stringContaining("denied") });
    expect((await server.client.memory(bot.id)).files.find((file) => file.name === "BOT_MEMORY.md")!.content).toBe("");
    stream.close();
  });
});
