import type { ChatEvent, ChatHistoryPage, ChatMessage, ChatSettings, ChatSettingsUpdate, ChatSnapshot, LivePatch, LiveState, Ok, SendMessageResponse } from "@botsman/protocol";
import { API, apiPath, chatStream } from "@botsman/protocol";
import { applyLivePatch, expectedHashes, hashesMatch, type TextHashes } from "./live-patch.ts";
import { addPending, applyChatEvent, applyChatSnapshot, applyHistoryPage, type ChatState, dropPending, emptyChat, failPending, markSent, withLive } from "./chat-state.ts";
import { currentSendMode, isBusy, type SendMode } from "./send-rule.ts";
import type { Session } from "./session.ts";
import { Store } from "./store.ts";
import type { StreamConnection, StreamMessage } from "./stream-connection.ts";

const HISTORY_PAGE = 50;
// Live patches folded since the last redraw, with the hashes their texts must have when drawn.
type WaitingLive = { live: LiveState; hashes: TextHashes };
// What a routine posted, its result or its error, that the owner is replying to. The next message quotes it.
export type ReplyQuote = { name: string; text: string; failed: boolean };

// How long live updates gather before the chat redraws: 50 ms, and 1 ms more for every 100 characters streamed so
// far, up to a second. Each redraw lays out the whole reply again, so a long reply redraws less often, and updates
// that pile up while a slow device is still drawing become one redraw instead of a queue of them.
export const LIVE_REDRAW_MS = 50;
const MAX_REDRAW_MS = 1_000;

export function liveRedrawDelay(live: LiveState): number {
  const streamed = live.streamingText.length + live.streamingThinking.length;
  return Math.min(MAX_REDRAW_MS, LIVE_REDRAW_MS + Math.floor(streamed / 100));
}

// How long after a failed read marker to send it again.
const MARK_READ_RETRY_MS = 5_000;

// One bot's chat: its state kept current from the stream, and the owner's actions on it.
export class ChatController {
  readonly botId: string;
  readonly state = new Store<ChatState>(emptyChat);
  readonly replyTo = new Store<ReplyQuote | null>(null);
  // The way of sending the owner picked for the next message. It lasts until they send, the reply ends, or they leave the chat.
  readonly pickedMode = new Store<SendMode | null>(null);
  readonly #session: Session;
  readonly #connection: StreamConnection;
  readonly #newRequestId: () => string;
  #unsubscribe: (() => void) | undefined;
  #watchers = 0;
  #viewers = 0;
  #loadingEarlier = false;
  #readUpTo = 0;
  #markReadTimer: ReturnType<typeof setTimeout> | undefined;
  #newestMessage: string | undefined;
  #waitingLive: WaitingLive | undefined;
  #liveTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(botId: string, session: Session, connection: StreamConnection, newRequestId: () => string) {
    this.botId = botId;
    this.#session = session;
    this.#connection = connection;
    this.#newRequestId = newRequestId;
    this.state.subscribe(() => this.#dropPickAfterReply());
  }

  // Follows the chat while at least one screen shows it.
  watch(): () => void {
    this.#watchers += 1;
    this.#unsubscribe ??= this.#connection.subscribe(chatStream(this.botId), (message) => this.#receive(message));
    return () => this.#unwatch();
  }

  // Counts the chat as seen until the returned function is called, so what it holds and what arrives is marked read.
  view(): () => void {
    this.#viewers += 1;
    this.#markRead();
    return () => void (this.#viewers -= 1);
  }

  // Goes back to the default way of sending, as when the owner leaves the chat.
  dropPickedMode(): void {
    this.pickedMode.set(null);
  }

  // Sends a message in the owner's picked mode, or the default for the bot's state. The text shows at once as pending.
  async send(text: string): Promise<void> {
    const mode = currentSendMode(this.state.get().live, this.pickedMode.get());
    this.dropPickedMode();
    const requestId = this.#newRequestId();
    this.state.update((state) => addPending(state, { requestId, text, mode, sent: false, failed: undefined }));
    await this.#post(requestId, text, mode);
  }

  // Sends a failed message again under the same request id, so the server can't run it twice.
  async retry(requestId: string): Promise<void> {
    const send = this.state.get().pending.find((other) => other.requestId === requestId);
    if (send === undefined) return;
    this.state.update((state) => addPending(state, { ...send, sent: false, failed: undefined }));
    await this.#post(send.requestId, send.text, send.mode);
  }

  discard(requestId: string): void {
    this.state.update((state) => dropPending(state, requestId));
  }

  async stop(): Promise<void> {
    await this.#session.request<Ok>("POST", apiPath(API.chatStop, { id: this.botId }));
  }

  // Gives the bot a turn to save, then compacts the chat. The live state shows it compacting.
  async compact(): Promise<void> {
    await this.#session.request<Ok>("POST", apiPath(API.chatCompact, { id: this.botId }));
  }

  // Starts a new context. Earlier messages stay visible above the notice.
  async clear(): Promise<void> {
    await this.#session.request<Ok>("POST", apiPath(API.chatClear, { id: this.botId }));
  }

  // Asks the model again after a reply failed.
  async retryReply(): Promise<void> {
    await this.#session.request<Ok>("POST", apiPath(API.chatRetry, { id: this.botId }));
  }

  async changeSettings(change: ChatSettingsUpdate): Promise<void> {
    const settings = await this.#session.request<ChatSettings>("PATCH", apiPath(API.chatSettings, { id: this.botId }), change);
    this.state.update((state) => ({ ...state, settings }));
  }

  // Loads the page of history before the oldest message shown.
  async loadEarlier(): Promise<void> {
    const { messages, hasEarlier } = this.state.get();
    const oldest = messages[0];
    if (!hasEarlier || oldest === undefined || this.#loadingEarlier) return;
    this.#loadingEarlier = true;
    try {
      const page = await this.#session.request<ChatHistoryPage>("GET", `${apiPath(API.chatHistory, { id: this.botId })}?before=${encodeURIComponent(oldest.id)}&limit=${HISTORY_PAGE}`);
      this.state.update((state) => applyHistoryPage(state, page));
    } finally {
      this.#loadingEarlier = false;
    }
  }

  // Loads earlier history until a message is shown, such as a routine result opened from its history. Answers whether
  // the chat still holds it.
  async findMessage(messageId: string): Promise<boolean> {
    const shown = () => this.state.get().messages.some((message) => message.id === messageId);
    while (!shown() && this.state.get().hasEarlier && this.state.get().status === "ready") {
      const before = this.state.get().messages.length;
      await this.loadEarlier();
      if (this.state.get().messages.length === before) break;
    }
    return shown();
  }

  async #post(requestId: string, text: string, mode: SendMode): Promise<void> {
    try {
      await this.#session.request<SendMessageResponse>("POST", apiPath(API.chatMessages, { id: this.botId }), { text, mode, requestId });
      this.state.update((state) => markSent(state, requestId));
    } catch (error) {
      this.state.update((state) => failPending(state, requestId, error instanceof Error ? error.message : "Couldn't send"));
    }
  }

  #receive(message: StreamMessage): void {
    if (message.type === "snapshot") {
      this.#dropWaitingLive();
      this.state.update((state) => applyChatSnapshot(state, message.snapshot as ChatSnapshot));
      return this.#markReadAgain();
    }
    if (message.type === "catchup") this.#markReadAgain();
    const events = (message.type === "catchup" ? message.events.map((item) => item.event) : [message.event]) as ChatEvent[];
    if (events.length === 0) return;
    if (events.every((event) => event.type === "live_patch")) return this.#holdLive(events);
    if (this.#applyInOrder(events)) this.#markRead();
  }

  // Folds a burst of patches and draws them shortly, so the burst draws once.
  #holdLive(events: Extract<ChatEvent, { type: "live_patch" }>[]): void {
    if (!events.every((event) => this.#fold(event.patch))) return;
    this.#liveTimer ??= setTimeout(() => this.#drawWaitingLive(), liveRedrawDelay(this.#waitingLive!.live));
  }

  // Applies events in sequence order. A message, totals or settings event first draws the patches before it.
  #applyInOrder(events: ChatEvent[]): boolean {
    for (const event of events) {
      const applied = event.type === "live_patch" ? this.#fold(event.patch) : this.#drawWaitingLive() && this.#applyOther(event);
      if (!applied) return false;
    }
    return this.#drawWaitingLive();
  }

  #applyOther(event: ChatEvent): true {
    this.state.update((state) => applyChatEvent(state, event) ?? state);
    return true;
  }

  // Folds a patch onto the waiting state, or onto the state on screen when nothing waits. A patch that fails its
  // check keeps the screen as it is and asks for a fresh snapshot.
  #fold(patch: LivePatch): boolean {
    const live = applyLivePatch(this.#waitingLive?.live ?? this.state.get().live, patch);
    if (live === undefined) return this.#resync();
    this.#waitingLive = { live, hashes: expectedHashes(this.#waitingLive?.hashes ?? new Map(), patch) };
    return true;
  }

  // Draws the folded patches, once each changed text matches its hash.
  #drawWaitingLive(): boolean {
    const waiting = this.#waitingLive;
    this.#dropWaitingLive();
    if (waiting === undefined) return true;
    if (!hashesMatch(waiting.live, waiting.hashes)) return this.#resync();
    this.state.update((state) => withLive(state, waiting.live));
    return true;
  }

  #resync(): false {
    this.#dropWaitingLive();
    this.#connection.resync(chatStream(this.botId));
    return false;
  }

  #dropWaitingLive(): void {
    clearTimeout(this.#liveTimer);
    this.#liveTimer = undefined;
    this.#waitingLive = undefined;
  }

  // While the owner can see the chat, moves the server's read marker to the newest message, so every device clears its unread count.
  // A marker that fails is sent again shortly, for as long as the owner still sees the chat.
  #markRead(): void {
    const newest = newestTime(this.state.get());
    if (this.#viewers === 0 || newest <= this.#readUpTo) return;
    clearTimeout(this.#markReadTimer);
    this.#readUpTo = newest;
    this.#session.request<Ok>("POST", apiPath(API.markRead, { id: this.botId }), { upTo: newest }).catch(() => {
      clearTimeout(this.#markReadTimer);
      this.#markReadTimer = setTimeout(() => this.#markReadAgain(), MARK_READ_RETRY_MS);
    });
  }

  // Sends the read marker even if it was sent before. A snapshot or catch-up follows a reconnect, and a marker sent
  // while the connection was down may not have arrived.
  #markReadAgain(): void {
    this.#readUpTo = 0;
    this.#markRead();
  }

  // A pick lasts no longer than the reply it was made during. A waiting message starts the next reply the moment one
  // ends, so the bot can stay busy, and only the new messages show the end.
  #dropPickAfterReply(): void {
    const { live, messages } = this.state.get();
    const arrived = messages.slice(messages.findLastIndex((message) => message.id === this.#newestMessage) + 1);
    if (!isBusy(live) || arrived.some(endsReply)) this.dropPickedMode();
    this.#newestMessage = messages.at(-1)?.id;
  }

  #unwatch(): void {
    this.#watchers -= 1;
    if (this.#watchers > 0) return;
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
    this.dropPickedMode();
    this.#dropWaitingLive();
  }
}

// Whether a message is the last of a reply: a finished answer, or the notice that the context was cleared. After a tool
// call, a failed attempt, or one cut off by a server restart, the same reply can go on.
function endsReply(message: ChatMessage): boolean {
  if (message.type === "notice") return message.kind === "reset";
  return message.type === "assistant" && !["toolUse", "error", "aborted"].includes(message.stopReason);
}

function newestTime(state: ChatState): number {
  return state.messages.reduce((newest, message) => ("at" in message && message.at !== null ? Math.max(newest, message.at) : newest), 0);
}
