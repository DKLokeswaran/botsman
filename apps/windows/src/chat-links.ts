import { openChatLink } from "@botsman/pc-ui";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

// Opens the chat of each link Windows hands the app, such as a clicked notification's, the one it started with included.
export async function followChatLinks(): Promise<void> {
  await listen("chat-link", () => void openWaitingLink());
  await openWaitingLink();
}

async function openWaitingLink(): Promise<void> {
  const link = await invoke<string | null>("take_chat_link");
  if (link !== null) openChatLink(link);
}
