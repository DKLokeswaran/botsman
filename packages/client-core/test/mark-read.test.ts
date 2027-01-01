import type { ChatMessage, ChatSnapshot } from "@botsman/protocol";
import { afterEach, expect, test, vi } from "vitest";
import { ChatController, emptyChat, type Session, type StreamConnection, type StreamListener } from "../src/index.ts";

afterEach(() => vi.useRealTimers());

// An open chat, recording each marker that reaches the server. While `network.down`, a marker never gets an answer, and
// while `network.failing`, it is refused at once and recorded in `refused`.
function openChat() {
  let listener: StreamListener = () => {};
  const marked: number[] = [];
  const refused: number[] = [];
  const network = { down: false, failing: false };
  const connection = { subscribe: (_stream: string, next: StreamListener) => ((listener = next), () => {}) } as unknown as StreamConnection;
  const session = {
    request: async (_method: string, _path: string, body: { upTo: number }) => {
      if (network.down) return new Promise(() => {});
      if (network.failing) {
        refused.push(body.upTo);
        throw new Error("no connection");
      }
      marked.push(body.upTo);
      return { ok: true };
    },
  } as unknown as Session;
  const chat = new ChatController("b1", session, connection, () => "r1");
  chat.watch();
  // Shows a chat whose newest message arrived at `at`.
  const arrive = (at: number) => {
    const message: Partial<ChatMessage> = { type: "assistant", id: String(at), at, stopReason: "stop" };
    listener({ type: "snapshot", stream: "chat:b1", epoch: "e", seq: at, snapshot: { ...emptyChat, messages: [message] } as unknown as ChatSnapshot });
  };
  // Reconnects with nothing missed.
  const reconnect = () => {
    network.down = false;
    listener({ type: "catchup", stream: "chat:b1", epoch: "e", events: [] });
  };
  return { chat, marked, refused, network, arrive, reconnect };
}

test("an open chat the owner can't see receives messages without marking them read", () => {
  const { chat, marked, arrive } = openChat();
  arrive(100);
  expect(chat.state.get().messages).toHaveLength(1);
  expect(marked).toEqual([]);
});

test("messages are marked read as they arrive while the owner sees the chat", () => {
  const { chat, marked, arrive } = openChat();
  chat.view();
  arrive(100);
  arrive(200);
  expect(marked).toEqual([100, 200]);
});

test("coming back to the chat marks what arrived meanwhile as read", () => {
  const { chat, marked, arrive } = openChat();
  const leave = chat.view();
  arrive(100);
  leave();
  arrive(200);
  expect(marked).toEqual([100]);
  chat.view();
  expect(marked).toEqual([100, 200]);
});

test("a chat shown on two screens stays seen until both are left", () => {
  const { chat, marked, arrive } = openChat();
  const leaveFirst = chat.view();
  const leaveSecond = chat.view();
  leaveFirst();
  arrive(100);
  leaveSecond();
  arrive(200);
  expect(marked).toEqual([100]);
});

test("coming back while the connection is down marks the chat read once it reconnects", () => {
  const { chat, marked, network, arrive, reconnect } = openChat();
  arrive(100);
  network.down = true;
  chat.view();
  expect(marked).toEqual([]);
  reconnect();
  expect(marked).toEqual([100]);
});

test("reconnecting marks nothing read while the owner can't see the chat", () => {
  const { marked, arrive, reconnect } = openChat();
  arrive(100);
  reconnect();
  expect(marked).toEqual([]);
});

test("a marker that fails is sent again every 5 seconds while the owner still sees the chat", async () => {
  vi.useFakeTimers();
  const { chat, marked, refused, network, arrive } = openChat();
  arrive(100);
  network.failing = true;
  chat.view();
  await vi.advanceTimersByTimeAsync(4_999);
  expect(refused).toEqual([100]);
  await vi.advanceTimersByTimeAsync(10_001);
  expect(refused).toEqual([100, 100, 100, 100]);
  network.failing = false;
  await vi.advanceTimersByTimeAsync(20_000);
  expect(marked).toEqual([100]);
});

test("leaving, coming back, and new messages don't add more retries while markers fail", async () => {
  vi.useFakeTimers();
  const { chat, marked, refused, network, arrive } = openChat();
  arrive(100);
  network.failing = true;
  for (let visit = 0; visit < 5; visit += 1) {
    const leave = chat.view();
    await vi.advanceTimersByTimeAsync(300);
    leave();
  }
  chat.view();
  arrive(200);
  await vi.advanceTimersByTimeAsync(300);
  refused.length = 0;
  await vi.advanceTimersByTimeAsync(60_000);
  expect(refused).toEqual(Array(12).fill(200));
  network.failing = false;
  await vi.advanceTimersByTimeAsync(20_000);
  expect(marked).toEqual([200]);
});

test("a marker that fails is not sent again once the owner has left the chat", async () => {
  vi.useFakeTimers();
  const { chat, marked, network, arrive } = openChat();
  arrive(100);
  network.failing = true;
  const leave = chat.view();
  leave();
  network.failing = false;
  await vi.advanceTimersByTimeAsync(20_000);
  expect(marked).toEqual([]);
  expect(vi.getTimerCount()).toBe(0);
});
