import type { ChatHistoryPage, ChatMessage } from "@botsman/protocol";
import { expect, test } from "vitest";
import { ChatController, type Session, type StreamConnection } from "../src/index.ts";

const message = (id: string): ChatMessage => ({ type: "user", id, at: Number(id), text: id, images: [] }) as unknown as ChatMessage;

// A chat showing the newest messages, whose server pages back through older ones, counting the pages asked for.
function chatWithHistory(shown: string[], pages: Record<string, ChatHistoryPage>) {
  let requests = 0;
  const session = {
    request: async (_method: string, path: string) => {
      requests += 1;
      const before = new URL(path, "http://x").searchParams.get("before")!;
      return pages[before] ?? { messages: [], hasEarlier: false };
    },
  } as unknown as Session;
  const chat = new ChatController("b1", session, {} as StreamConnection, () => "r1");
  chat.state.update((state) => ({ ...state, status: "ready", messages: shown.map(message), hasEarlier: true }));
  return { chat, requests: () => requests };
}

test("finding a message loads earlier pages until it shows", async () => {
  const { chat, requests } = chatWithHistory(["5", "6"], {
    "5": { messages: [message("3"), message("4")], hasEarlier: true },
    "3": { messages: [message("1"), message("2")], hasEarlier: false },
  });
  expect(await chat.findMessage("1")).toBe(true);
  expect(requests()).toBe(2);
});

test("finding a message already shown loads nothing", async () => {
  const { chat, requests } = chatWithHistory(["5", "6"], {});
  expect(await chat.findMessage("6")).toBe(true);
  expect(requests()).toBe(0);
});

test("a message no longer in the chat is not found once the history runs out", async () => {
  const { chat } = chatWithHistory(["5", "6"], { "5": { messages: [message("4")], hasEarlier: false } });
  expect(await chat.findMessage("1")).toBe(false);
});

test("finding stops when a page adds nothing, though the server says there is more", async () => {
  const { chat, requests } = chatWithHistory(["5", "6"], { "5": { messages: [message("5")], hasEarlier: true } });
  expect(await chat.findMessage("1")).toBe(false);
  expect(requests()).toBe(1);
});
