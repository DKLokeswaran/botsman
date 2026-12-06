import type { ChatMessage, LivePatch, LiveState, StreamEvent } from "@botsman/protocol";
import { readFileSync } from "node:fs";
import { expect, test, vi } from "vitest";
import { ChatController, emptyChat, fadesIn, LIVE_REDRAW_MS, liveRedrawDelay, type Session, type StreamConnection, type StreamListener, type StreamMessage } from "../src/index.ts";

const STREAM = "chat:b1";
const live = (streamingText: string): LiveState => ({ ...emptyChat.live, running: true, streamingText });
// Patches the server sent for each chain of live states, each from the state before it, starting idle. They were made
// once with the server's diff. A change to the patch format fails these tests, and the file is made again.
type PatchStep = { state: LiveState; patch: LivePatch };
type PatchChain = "burst" | "clearAndSlide" | "almost" | "reconnect";
const chains = JSON.parse(readFileSync(new URL("./fixtures/live-patches.json", import.meta.url), "utf8")) as Record<PatchChain, PatchStep[]>;

const reply: ChatMessage = { type: "assistant", id: "2", at: 1, text: "done", thinking: "", toolCalls: [], model: null, usage: null, stopReason: "stop", error: null };

// A chat fed by hand from an idle start, counting how often its state changes and how often it asked to resync.
function watchedChat() {
  let listener: StreamListener = () => {};
  const resync = vi.fn();
  const connection = { subscribe: (_stream: string, next: StreamListener) => ((listener = next), () => {}), resync } as unknown as StreamConnection;
  const session = { request: async () => ({ ok: true }) } as unknown as Session;
  const chat = new ChatController("b1", session, connection, () => "r1");
  chat.watch();
  let changes = 0;
  chat.state.subscribe(() => (changes += 1));
  const send = (event: StreamEvent) => listener({ type: "event", stream: STREAM, epoch: "e", seq: 1, event });
  // Sends each step's patch in order, as the server does.
  const sendPatches = (steps: PatchStep[]) => {
    for (const step of steps) send({ type: "live_patch", patch: step.patch });
  };
  const deliver = (message: StreamMessage) => listener(message);
  return { chat, send, sendPatches, deliver, resync, changes: () => changes };
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("a burst of patches draws once, with all of them folded in", async () => {
  const { chat, sendPatches, changes } = watchedChat();
  sendPatches(chains.burst);
  expect(changes()).toBe(0);
  await pause(LIVE_REDRAW_MS * 2);
  expect(changes()).toBe(1);
  expect(chat.state.get().live.streamingText).toBe("word ".repeat(20));
});

test("a burst holding a clear or a sliding window drop folds exactly", async () => {
  const { chat, sendPatches } = watchedChat();
  sendPatches(chains.clearAndSlide);
  await pause(LIVE_REDRAW_MS * 2);
  expect(chat.state.get().live.streamingText).toBe("");
  expect(chat.state.get().live.tools[0]!.output).toBe("b\nc\nd\n");
});

test("a message draws the waiting live state first, so nothing shows out of order", () => {
  const { chat, send, sendPatches, changes } = watchedChat();
  sendPatches(chains.almost);
  send({ type: "message", message: reply });
  expect(changes()).toBe(2);
  expect(chat.state.get().live.streamingText).toBe("almost");
  expect(chat.state.get().messages).toEqual([reply]);
});

test("a patch that fails its check while folding keeps the screen and asks to resync", async () => {
  const { chat, send, resync, changes } = watchedChat();
  send({ type: "live_patch", patch: { streamingText: { drop: 3, append: "x", length: 1, hash: 0 } } });
  await pause(LIVE_REDRAW_MS * 2);
  expect(changes()).toBe(0);
  expect(chat.state.get().live).toEqual(emptyChat.live);
  expect(resync).toHaveBeenCalledWith(STREAM);
});

test("a patch that fails its check inside a mixed catch-up stops there and asks to resync", () => {
  const { chat, deliver, resync } = watchedChat();
  const bad = { type: "live_patch" as const, patch: { streamingText: { drop: 9, append: "", length: 0, hash: 0 } } };
  deliver({ type: "catchup", stream: STREAM, epoch: "e", events: [{ seq: 1, event: bad }, { seq: 2, event: { type: "message", message: reply } }] });
  expect(chat.state.get().messages).toEqual([]);
  expect(resync).toHaveBeenCalledOnce();
});

test("the hash is checked once per field when drawing", async () => {
  const { chat, send, resync } = watchedChat();
  send({ type: "live_patch", patch: { streamingText: { drop: 0, append: "Hello", length: 5, hash: 1 } } });
  await pause(LIVE_REDRAW_MS * 2);
  expect(chat.state.get().live.streamingText).toBe("");
  expect(resync).toHaveBeenCalledOnce();
});

test("an empty catch-up changes nothing", () => {
  const { deliver, changes } = watchedChat();
  deliver({ type: "catchup", stream: STREAM, epoch: "e", events: [] });
  expect(changes()).toBe(0);
});

test("a catch-up after a reconnect folds onto the patches still waiting to be drawn", async () => {
  const { chat, deliver, sendPatches } = watchedChat();
  const [hello, helloHow] = chains.reconnect;
  sendPatches([hello!]);
  const patch = helloHow!.patch;
  deliver({ type: "catchup", stream: STREAM, epoch: "e", events: [{ seq: 2, event: { type: "live_patch", patch } }] });
  await pause(LIVE_REDRAW_MS * 2);
  expect(chat.state.get().live.streamingText).toBe("Hello, how");
});

test("a longer reply redraws less often, up to once a second", () => {
  expect(liveRedrawDelay(live(""))).toBe(LIVE_REDRAW_MS);
  expect(liveRedrawDelay(live("x".repeat(10_000)))).toBe(LIVE_REDRAW_MS + 100);
  expect(liveRedrawDelay(live("x".repeat(500_000)))).toBe(1_000);
});

test("only a short streaming reply fades in", () => {
  expect(fadesIn("short", true)).toBe(true);
  expect(fadesIn("short", false)).toBe(false);
  expect(fadesIn("x".repeat(5_000), true)).toBe(false);
});
