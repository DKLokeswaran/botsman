import { useEffect, useMemo } from "react";
import type { ChatController } from "../chat-controller.ts";
import { type ChatItem, chatItems } from "../chat-items.ts";
import type { ChatState } from "../chat-state.ts";
import { chatSubtitle, contextTokens } from "../format.ts";
import { type ModelProblem, modelProblem } from "../model-selection.ts";
import { isBusy, offeredSendModes, type SendMode } from "../send-rule.ts";
import { useBotsmanClient } from "./client-context.tsx";
import { useConnectionStatus, useNeedsYou, useStore } from "./use-server-state.ts";
import { useModels } from "./use-models.ts";

export type ChatView = {
  chat: ChatController;
  state: ChatState;
  items: ChatItem[];
  sendModes: SendMode[];
  busy: boolean;
  reconnecting: boolean;
  subtitle: string;
  // Why the chat can't run, once its settings and the models have loaded.
  problem: ModelProblem | undefined;
};

// One bot's chat, followed for as long as the screen showing it is mounted.
export function useChat(botId: string): ChatView {
  const client = useBotsmanClient();
  const chat = useMemo(() => client.chat(botId), [client, botId]);
  useEffect(() => chat.watch(), [chat]);
  const state = useStore(chat.state);
  const approvals = useNeedsYou();
  const items = useMemo(() => chatItems(state, botId, approvals), [state, botId, approvals]);
  const sendModes = useMemo(() => offeredSendModes(state.live), [state.live]);
  const reconnecting = useConnectionStatus() === "reconnecting";
  const { models, loading } = useModels();
  return {
    chat,
    state,
    items,
    sendModes,
    busy: isBusy(state.live),
    reconnecting,
    subtitle: chatSubtitle(state.settings, state.totals.usage.cost, models, contextTokens(state.messages)),
    problem: loading || state.status === "loading" ? undefined : modelProblem(models, state.settings.model),
  };
}
