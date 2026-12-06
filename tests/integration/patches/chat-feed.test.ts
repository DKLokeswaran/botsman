import { applyLivePatch, expectedHashes, hashesMatch } from "@botsman/client-core";
import type { ChatSnapshot, LiveState } from "@botsman/protocol";
import { BOT, feedWithEvents, piLive, settings } from "@botsman/server/test/chat-feed-setup.ts";
import { describe, expect, it } from "vitest";

describe("chat feed", () => {
  it("rebuilds Pi's live state exactly by folding every patch onto any snapshot", () => {
    const { feed, events } = feedWithEvents();
    const texts = ["He", "Hello", "Hello, how", "Hello, how are you"];
    feed.update(BOT, { entries: [], docs: piLive(texts[0]) });
    const snapshot: ChatSnapshot = feed.snapshot(BOT, settings);
    const from = events.length;
    for (const text of texts.slice(1)) feed.update(BOT, { entries: [], docs: piLive(text) });
    let live: LiveState | undefined = snapshot.live;
    for (const event of events.slice(from)) {
      if (event.type !== "live_patch") continue;
      live = applyLivePatch(live!, event.patch);
      expect(hashesMatch(live!, expectedHashes(new Map(), event.patch))).toBe(true);
    }
    expect(live?.streamingText).toBe("Hello, how are you");
    expect(feed.snapshot(BOT, settings).live).toEqual(live);
  });
});
