import type { ChatMessage, ChatSnapshot } from "@botsman/protocol";
import { expect, test } from "vitest";
import { ChatController, emptyChat, type Session, type StreamConnection, type StreamListener } from "../src/index.ts";

const answer = (id: string, stopReason: string): Partial<ChatMessage> => ({ type: "assistant", id, at: null, stopReason });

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
  const show = (live: { running: boolean }, messages: Partial<ChatMessage>[] = []) => {
    const snapshot = { ...emptyChat, messages, live: { ...emptyChat.live, ...live } } as unknown as ChatSnapshot;
    listener({ type: "snapshot", stream: "chat:b1", epoch: "e", seq: 1, snapshot });
  };
  show({ running: true });
  return { chat, posted, show, unwatch };
}

test("a picked Queue applies to one message, then sending steers again", async () => {
  const { chat, posted } = busyChat();
  chat.pickedMode.set("queue");
  await chat.send("later");
  await chat.send("now");
  expect(posted).toEqual(["queue", "steer"]);
});

test("a picked Queue is dropped when the reply ends", () => {
  const { chat, show } = busyChat();
  chat.pickedMode.set("queue");
  show({ running: true });
  expect(chat.pickedMode.get()).toBe("queue");
  show({ running: false });
  expect(chat.pickedMode.get()).toBeNull();
});

test("a picked Queue is dropped when a reply ends and a waiting message starts the next one at once", () => {
  const { chat, show } = busyChat();
  chat.pickedMode.set("queue");
  show({ running: true }, [answer("1", "stop")]);
  expect(chat.pickedMode.get()).toBeNull();

  // Picked during the second reply, it lasts until that reply ends.
  chat.pickedMode.set("queue");
  show({ running: true }, [answer("1", "stop"), answer("2", "toolUse")]);
  expect(chat.pickedMode.get()).toBe("queue");
  show({ running: true }, [answer("1", "stop"), answer("2", "toolUse"), answer("3", "stop")]);
  expect(chat.pickedMode.get()).toBeNull();
});

test("a picked Queue is dropped when clearing the context ends the reply", () => {
  const { chat, show } = busyChat();
  chat.pickedMode.set("queue");
  show({ running: true }, [answer("1", "toolUse"), { type: "notice", id: "2", kind: "reset" }]);
  expect(chat.pickedMode.get()).toBeNull();
});

test("a picked Queue lasts through tool calls, retried attempts, and a server restart", () => {
  const { chat, show } = busyChat();
  chat.pickedMode.set("queue");
  show({ running: true }, [answer("1", "toolUse"), answer("2", "error"), answer("3", "aborted")]);
  expect(chat.pickedMode.get()).toBe("queue");
});

test("a picked Queue lasts when an earlier reply is loaded or drops out of the loaded messages", () => {
  const { chat, show } = busyChat();
  show({ running: true }, [answer("2", "toolUse")]);
  chat.pickedMode.set("queue");
  show({ running: true }, [answer("1", "stop"), answer("2", "toolUse")]);
  expect(chat.pickedMode.get()).toBe("queue");
  show({ running: true }, [answer("2", "toolUse"), answer("3", "toolUse")]);
  expect(chat.pickedMode.get()).toBe("queue");
});

test("a picked Queue is dropped when the owner leaves the chat", () => {
  const { chat, unwatch } = busyChat();
  chat.pickedMode.set("queue");
  unwatch();
  expect(chat.pickedMode.get()).toBeNull();
});
