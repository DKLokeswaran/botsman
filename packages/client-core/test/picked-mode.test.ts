import type { ChatSnapshot } from "@botsman/protocol";
import { expect, test } from "vitest";
import { ChatController, emptyChat, type Session, type StreamConnection, type StreamListener } from "../src/index.ts";

// A chat whose bot is replying, recording the mode of each message it posts.
function busyChat() {
  let listener: StreamListener = () => {};
  const posted: unknown[] = [];
  const connection = { subscribe: (_stream: string, next: StreamListener) => ((listener = next), () => {}) } as unknown as StreamConnection;
  const session = {
    request: async (_method: string, _path: string, body: { mode?: string }) => {
      posted.push(body.mode);
      return { ok: true };
    },
  } as unknown as Session;
  const chat = new ChatController("b1", session, connection, () => "r1");
  const unwatch = chat.watch();
  const setRunning = (running: boolean, stopReasons: string[] = []) => {
    const messages = stopReasons.map((stopReason, index) => ({ type: "assistant", id: `m${index}`, at: null, stopReason }));
    const snapshot = { ...emptyChat, messages, live: { ...emptyChat.live, running } } as unknown as ChatSnapshot;
    listener({ type: "snapshot", stream: "chat:b1", epoch: "e", seq: 1, snapshot });
  };
  setRunning(true);
  return { chat, posted, setRunning, unwatch };
}

test("a picked Queue applies to one message, then sending steers again", async () => {
  const { chat, posted } = busyChat();
  chat.pickedMode.set("queue");
  await chat.send("later");
  await chat.send("now");
  expect(posted).toEqual(["queue", "steer"]);
});

test("a picked Queue is dropped when the reply ends", () => {
  const { chat, setRunning } = busyChat();
  chat.pickedMode.set("queue");
  setRunning(true);
  expect(chat.pickedMode.get()).toBe("queue");
  setRunning(false);
  expect(chat.pickedMode.get()).toBeNull();
});

test("a picked Queue is dropped when the reply ends and a waiting message starts the next one at once", () => {
  const { chat, setRunning } = busyChat();
  chat.pickedMode.set("queue");
  setRunning(true, ["stop"]);
  expect(chat.pickedMode.get()).toBeNull();

  // Picked during the second reply, it lasts through that reply.
  chat.pickedMode.set("queue");
  setRunning(true, ["stop"]);
  expect(chat.pickedMode.get()).toBe("queue");
});

test("a picked Queue lasts through tool calls and retried attempts", () => {
  const { chat, setRunning } = busyChat();
  chat.pickedMode.set("queue");
  setRunning(true, ["toolUse", "error"]);
  expect(chat.pickedMode.get()).toBe("queue");
});

test("a picked Queue is dropped when the owner leaves the chat", () => {
  const { chat, unwatch } = busyChat();
  chat.pickedMode.set("queue");
  unwatch();
  expect(chat.pickedMode.get()).toBeNull();
});
