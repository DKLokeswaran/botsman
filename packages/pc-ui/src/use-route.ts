import { chatLinkBotId } from "@botsman/client-core";
import { useSyncExternalStore } from "react";

// The screen the address bar names, read from the part after `#`. Hash routes work the same in a browser tab
// and in the Windows app's window.
export type Route =
  | { name: "home" | "new-bot" | "providers" | "usage" | "settings" | "alerts" | "all-routines" }
  | { name: "provider"; providerId: string }
  | { name: "bot" | "bot-settings" | "memory" | "notes" | "routines"; botId: string }
  // `messageId` scrolls the chat to a message, such as a routine's result.
  | { name: "chat"; botId: string; messageId?: string }
  | { name: "note"; botId: string; note: string }
  | { name: "new-routine"; botId?: string }
  | { name: "edit-routine" | "routine-runs"; routineId: string };

export function useRoute(): Route {
  return parseRoute(useSyncExternalStore(subscribe, currentHash, currentHash));
}

const at = (...parts: string[]) => `#/${parts.map(encodeURIComponent).join("/")}`;

export const chatHref = (botId: string, messageId?: string) => (messageId === undefined ? at("chat", botId) : at("chat", botId, messageId));

// Opens the chat a `botsman://chat/<bot id>` link names. Any other link is ignored.
export function openChatLink(link: string): void {
  const botId = chatLinkBotId(link);
  if (botId !== undefined) window.location.hash = chatHref(botId);
}

export const providerHref = (providerId: string) => at("provider", providerId);
export const botInfoHref = (botId: string) => at("bot", botId);
export const botSettingsHref = (botId: string) => at("bot-settings", botId);
export const memoryHref = (botId: string) => at("memory", botId);
export const notesHref = (botId: string) => at("notes", botId);
export const noteHref = (botId: string, note: string) => at("note", botId, note);
export const routinesHref = (botId?: string) => (botId === undefined ? at("routines") : at("routines", botId));
export const newRoutineHref = (botId?: string) => (botId === undefined ? at("routine", "new") : at("routine", "new", botId));
export const editRoutineHref = (routineId: string) => at("routine", "edit", routineId);
export const routineRunsHref = (routineId: string) => at("routine", "runs", routineId);

const BOT_ROUTES = ["bot", "bot-settings", "memory", "notes", "routines"] as const;
const PLAIN_ROUTES = ["new-bot", "providers", "usage", "settings", "alerts"] as const;

function parseRoute(hash: string): Route {
  const [name, id, extra] = hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  if (name === "routine") return routineRoute(id, extra);
  if (name === "provider" && id) return { name, providerId: id };
  if (id) return botRoute(name, id, extra) ?? { name: "home" };
  if (name === "routines") return { name: "all-routines" };
  const plain = PLAIN_ROUTES.find((route) => route === name);
  return plain === undefined ? { name: "home" } : { name: plain };
}

// The pages of one bot: its chat, maybe opened at a message, a note, and its other pages.
function botRoute(name: string | undefined, botId: string, extra: string | undefined): Route | undefined {
  if (name === "chat") return extra ? { name: "chat", botId, messageId: extra } : { name: "chat", botId };
  if (name === "note") return extra ? { name: "note", botId, note: extra } : undefined;
  const page = BOT_ROUTES.find((route) => route === name);
  return page === undefined ? undefined : { name: page, botId };
}

// The routine pages: a new routine, maybe on a bot, and a routine's edit form or history.
function routineRoute(page: string | undefined, id: string | undefined): Route {
  if (page === "new") return id ? { name: "new-routine", botId: id } : { name: "new-routine" };
  if ((page === "edit" || page === "runs") && id) return { name: page === "edit" ? "edit-routine" : "routine-runs", routineId: id };
  return { name: "all-routines" };
}

function currentHash(): string {
  return window.location.hash;
}

function subscribe(listener: () => void): () => void {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
}
