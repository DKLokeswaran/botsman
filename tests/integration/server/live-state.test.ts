import { chatStream } from "@botsman/protocol";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setUpServer, startTestServer, type TestServer, waitForApproval } from "@botsman/server/test/helpers.ts";
import { type LiveStreamClient, openLiveStream } from "../live-stream-client.ts";

// Every live patch the server sends through a chat's main paths, applied by client-core. A patch that fails its check
// fails the test, and after each path the rebuilt live state must equal the one a fresh snapshot gives.
describe("live state rebuilt from patches", () => {
  let server: TestServer;
  let botId: string;
  let stream: LiveStreamClient;
  let chat: string;

  beforeAll(async () => {
    server = await startTestServer();
    botId = await setUpServer(server);
    chat = chatStream(botId);
    stream = await openStream();
  });

  afterAll(async () => {
    stream?.close();
    await server?.botsman.stop();
    server?.root.cleanup();
  });

  // Opens a stream on the chat and waits for its snapshot.
  async function openStream(): Promise<LiveStreamClient> {
    const opened = await openLiveStream(server.client);
    opened.subscribe(chat);
    await opened.waitFor((message) => message.type === "snapshot" && message.stream === chat);
    return opened;
  }

  // Waits for the reply to end, then checks the rebuilt live state against a fresh snapshot's.
  async function expectSameAsSnapshot(): Promise<void> {
    const rebuilt = await stream.waitForLive(chat, (state) => !state.running);
    const fresh = await openStream();
    expect(rebuilt).toEqual(await fresh.waitForLive(chat, (state) => !state.running));
    fresh.close();
  }

  it("matches after a reply", async () => {
    await server.client.send(botId, "hello there");
    await stream.waitForMessage(chat, (message) => message.type === "assistant" && message.text === "echo: hello there");
    await expectSameAsSnapshot();
  });

  it("matches after a reply is stopped", async () => {
    await server.client.send(botId, "slow 3000");
    await stream.waitForLive(chat, (state) => state.streamingText.length > 0);
    await server.client.stop(botId);
    await expectSameAsSnapshot();
  });

  it("matches after a message is queued and another steers", async () => {
    await server.client.send(botId, "slow 400");
    await stream.waitForLive(chat, (state) => state.running);
    await server.client.send(botId, "after the reply", "queue");
    await stream.waitForLive(chat, (state) => state.queued.length > 0);
    await server.client.send(botId, "steer note", "steer");
    await stream.waitForMessage(chat, (message) => message.type === "assistant" && message.text === "echo: steer note");
    await expectSameAsSnapshot();
  });

  it("matches after a tool waits for approval and runs", async () => {
    await server.client.send(botId, 'tool read {"path":"/etc/hostname"}');
    await stream.waitForLive(chat, (state) => state.tools.some((tool) => tool.awaitingApproval !== null));
    await server.client.answerApproval((await waitForApproval(server.client, botId)).id, "allow_once");
    await stream.waitForMessage(chat, (message) => message.type === "tool_result" && message.toolName === "read");
    await expectSameAsSnapshot();
  });

  it("matches after a memory edit waits for approval and is denied", async () => {
    await server.client.send(botId, 'tool memory {"action":"edit_memory","content":"Likes tea."}');
    await stream.waitForLive(chat, (state) => state.tools.some((tool) => tool.awaitingApproval !== null));
    await server.client.answerApproval((await waitForApproval(server.client, botId)).id, "deny");
    await stream.waitForMessage(chat, (message) => message.type === "tool_result" && message.toolName === "memory");
    await expectSameAsSnapshot();
  });

  it("matches after catching up on a reply missed while away", async () => {
    const position = stream.positions.get(chat)!;
    const live = stream.live.get(chat)!;
    stream.close();
    await server.client.send(botId, "slow 400");
    await new Promise((resolve) => setTimeout(resolve, 300));
    stream = await openLiveStream(server.client);
    stream.positions.set(chat, position);
    stream.live.set(chat, live);
    stream.subscribe(chat, true);
    await stream.waitFor((message) => message.type === "catchup" && message.stream === chat);
    await stream.waitForMessage(chat, (message) => message.type === "assistant" && message.text.endsWith("word399"));
    await expectSameAsSnapshot();
  });
});
