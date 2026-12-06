import { describe, expect, it } from "vitest";
import type { ViewEntry } from "../../src/events/chat-view.ts";
import { BOT, feedWithEvents, piLive } from "../chat-feed-setup.ts";

const assistant = (id: number, text: string): ViewEntry => ({
  id,
  kind: "pi.assistant",
  model: [{ role: "assistant", content: [{ type: "text", text }], provider: "p", model: "m", usage: undefined, stopReason: "stop", timestamp: 1 } as never],
});

describe("chat feed", () => {
  it("sends one patch straight away for each view that changes the live state, and nothing otherwise", () => {
    const { feed, patches } = feedWithEvents();
    feed.update(BOT, { entries: [], docs: piLive("Hello") });
    expect(patches()).toHaveLength(1);
    feed.update(BOT, { entries: [], docs: piLive("Hello") });
    expect(patches()).toHaveLength(1);
    feed.update(BOT, { entries: [], docs: piLive("Hello, how") });
    expect(patches().at(-1)).toEqual({ type: "live_patch", patch: { streamingText: expect.objectContaining({ drop: 0, append: ", how" }) } });
  });

  it("sends a finished message before the patch that clears its preview", () => {
    const { feed, events } = feedWithEvents();
    feed.update(BOT, { entries: [], docs: piLive("Done") });
    feed.update(BOT, { entries: [assistant(1, "Done")], docs: piLive(undefined) });
    expect(events.slice(-2).map((event) => event.type)).toEqual(["message", "live_patch"]);
  });

  it("alerts a model failure once, never on Stop, and not for a failure already there at the first view", () => {
    const restarted = feedWithEvents();
    restarted.feed.update(BOT, { entries: [], docs: piLive(undefined, { reason: "model_error" }) });
    expect(restarted.failures).toEqual([]);

    const { feed, failures } = feedWithEvents();
    feed.update(BOT, { entries: [], docs: piLive("Hi") });
    feed.update(BOT, { entries: [], docs: piLive(undefined, { reason: "model_error" }) });
    feed.update(BOT, { entries: [], docs: piLive(undefined, { reason: "model_error" }) });
    expect(failures).toEqual(["model_error"]);
    feed.update(BOT, { entries: [], docs: piLive("Again") });
    feed.update(BOT, { entries: [], docs: piLive(undefined, { reason: "aborted" }) });
    expect(failures).toEqual(["model_error"]);
  });
});
