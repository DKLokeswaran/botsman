import { chatStream } from "@botsman/protocol";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setUpServer, startTestServer, type TestServer } from "@botsman/server/test/helpers.ts";
import { type LiveStreamClient, openLiveStream } from "../live-stream-client.ts";

// Catching up in the middle of a reply: the server's patches, applied by client-core on top of the state the app had,
// end on the same live state a fresh snapshot gives.
describe("catch-up", () => {
  let server: TestServer;
  let botId: string;
  let stream: LiveStreamClient;
  let chat: string;

  beforeAll(async () => {
    server = await startTestServer();
    botId = await setUpServer(server);
    chat = chatStream(botId);
    stream = await openLiveStream(server.client);
    stream.subscribe(chat);
    await stream.waitFor((message) => message.type === "snapshot" && message.stream === chat);
  });

  afterAll(async () => {
    await server?.botsman.stop();
    server?.root.cleanup();
  });

  it("catches up in the middle of a reply with patches only, ending on the server's own state", async () => {
    await server.client.send(botId, "slow 3000");
    await stream.waitForLive(chat, (live) => live.streamingText.length > 0);
    const position = stream.positions.get(chat)!;
    const live = stream.live.get(chat)!;
    stream.close();
    await new Promise((resolve) => setTimeout(resolve, 300));
    const again = await openLiveStream(server.client);
    again.positions.set(chat, position);
    again.live.set(chat, live);
    again.subscribe(chat, true);
    const catchup = await again.waitFor((message) => message.type === "catchup" && message.stream === chat);
    expect(catchup.type === "catchup" && catchup.events.length > 0 && catchup.events.every((item) => item.event.type === "live_patch")).toBe(true);
    const caughtUp = again.live.get(chat)!.streamingText;
    const fresh = await openLiveStream(server.client);
    fresh.subscribe(chat);
    await fresh.waitFor((message) => message.type === "snapshot" && message.stream === chat);
    await again.waitForLive(chat, (state) => state.streamingText.length > caughtUp.length);
    await server.client.stop(botId);
    const ended = await again.waitForLive(chat, (state) => !state.running);
    expect(ended).toEqual(await fresh.waitForLive(chat, (state) => !state.running));
    fresh.close();
    again.close();
  });
});
