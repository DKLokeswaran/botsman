import type { ChatMessage, ChatSnapshot } from "@botsman/protocol";
import { expect, test } from "vitest";
import { ChatController, emptyChat, type Session, type StreamConnection, type StreamListener } from "../src/index.ts";

// An open chat, recording each time it marks itself read up to.
function openChat() {
  let listener: StreamListener = () => {};
  const marked: number[] = [];
  const connection = { subscribe: (_stream: string, next: StreamListener) => ((listener = next), () => {}) } as unknown as StreamConnection;
  const session = {
    request: async (_method: string, _path: string, body: { upTo: number }) => {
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
  return { chat, marked, arrive };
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
