import { chatStream, type StreamEvent } from "@botsman/protocol";
import { ChatFeed } from "../src/events/chat-feed.ts";
import { StreamHub } from "../src/events/stream-hub.ts";

export const BOT = "b1";
export const settings = { model: null, thinkingLevel: "medium" as const };

// Pi's live document while a reply is written, with an optional failure.
export function piLive(text: string | undefined, runFailure?: { reason: string }) {
  const generation = text === undefined ? undefined : { message: { content: [{ type: "text", text }] } };
  return { "pi.live": { ...(text === undefined ? {} : { run: {} }), generation, runFailure } };
}

// A chat feed for one bot, keeping every event it sends and every failure it alerts.
export function feedWithEvents() {
  const hub = new StreamHub<StreamEvent>();
  const events: StreamEvent[] = [];
  const failures: string[] = [];
  hub.subscribe(chatStream(BOT), (item) => events.push(item.event));
  const feed = new ChatFeed(hub, () => new Map(), (_bot, failure) => failures.push(failure.reason));
  return { feed, events, failures, patches: () => events.filter((event) => event.type === "live_patch") };
}
