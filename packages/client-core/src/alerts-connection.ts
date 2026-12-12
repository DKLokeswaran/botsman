import type { Alert, AlertsServerMessage, Bot } from "@botsman/protocol";
import { ALERTS_CONNECTION } from "@botsman/protocol";
import type { SocketLike } from "./stream-connection.ts";

const { firstRetryMs, longestRetryMs, pingEveryMs, pongWithinMs } = ALERTS_CONNECTION;

export type AlertsConnectionOptions = {
  url: string;
  createSocket: (url: string) => SocketLike;
  token: () => Promise<string>;
  onAlert: (alert: Alert) => void;
};

// Follows the alerts stream while an app is open. After a drop it sends where it left off, so missed alerts arrive
// once; a reset means they can't, and the app's other screens already show what waits.
export class AlertsConnection {
  readonly #options: AlertsConnectionOptions;
  #position = { epoch: "", seq: 0 };
  #socket: SocketLike | undefined;
  #running = false;
  #retryMs: number = firstRetryMs;
  #retryTimer: ReturnType<typeof setTimeout> | undefined;
  #pingTimer: ReturnType<typeof setInterval> | undefined;
  #pongTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: AlertsConnectionOptions) {
    this.#options = options;
  }

  start(): void {
    if (this.#running) return;
    this.#running = true;
    void this.#connect();
  }

  stop(): void {
    this.#running = false;
    clearTimeout(this.#retryTimer);
    this.#drop();
  }

  async #connect(): Promise<void> {
    const token = await this.#options.token().catch(() => undefined);
    if (!this.#running) return;
    if (token === undefined) return this.#retry();
    const socket = this.#options.createSocket(this.#options.url);
    this.#socket = socket;
    socket.onopen = () => socket.send(JSON.stringify({ type: "hello", token, ...this.#position }));
    socket.onmessage = (event: { data: unknown }) => this.#receive(JSON.parse(String(event.data)) as AlertsServerMessage);
    socket.onclose = () => this.#socket === socket && this.#retry();
    socket.onerror = () => socket.close();
    this.#pingTimer = setInterval(() => this.#ping(socket), pingEveryMs);
  }

  // A socket that stops answering pings is treated as lost, so a silent drop still reconnects.
  #ping(socket: SocketLike): void {
    socket.send(JSON.stringify({ type: "ping" }));
    clearTimeout(this.#pongTimer);
    this.#pongTimer = setTimeout(() => this.#socket === socket && this.#retry(), pongWithinMs);
  }

  #receive(message: AlertsServerMessage): void {
    if (message.type === "pong") return clearTimeout(this.#pongTimer);
    if (message.type === "ready") this.#retryMs = firstRetryMs;
    if (message.type === "alert" || message.type === "reset") {
      this.#retryMs = firstRetryMs;
      this.#position = { epoch: message.epoch, seq: message.seq };
    }
    if (message.type === "alert") this.#options.onAlert(message.alert);
  }

  #retry(): void {
    this.#drop();
    if (!this.#running) return;
    this.#retryTimer = setTimeout(() => void this.#connect(), this.#retryMs);
    this.#retryMs = Math.min(this.#retryMs * 2, longestRetryMs);
  }

  #drop(): void {
    clearInterval(this.#pingTimer);
    clearTimeout(this.#pongTimer);
    const socket = this.#socket;
    this.#socket = undefined;
    socket?.close();
  }
}

// How a notification words each alert kind, with {bot} for the bot's name. Background connections get the same text.
export const ALERT_TEMPLATES: Record<Alert["kind"], string> = {
  approval: "{bot} needs your approval",
  question: "{bot} has a question",
  routine_result: "{bot} has a new routine result",
  failure: "{bot}'s reply failed",
  channel_mention: "{bot} mentioned you in a channel",
  routine_created: "{bot} created a routine",
  skill_created: "{bot} created a skill",
};

// The wording for an alert kind added after this build, and the name for a bot the app hasn't heard of yet.
const UNKNOWN_KIND_TEMPLATE = "{bot} needs you";
const UNNAMED_BOT = "A bot";

// Everything a background connection words its notifications with: each kind's template, and the two fallbacks under
// the keys the protocol names.
export const ALERT_WORDING: Record<string, string> = {
  ...ALERT_TEMPLATES,
  [ALERTS_CONNECTION.unknownKindKey]: UNKNOWN_KIND_TEMPLATE,
  [ALERTS_CONNECTION.unnamedBotKey]: UNNAMED_BOT,
};

// How a notification words an alert, titled with the app's name.
export function alertText(appName: string, alert: Alert, bots: readonly Pick<Bot, "id" | "name">[]): { title: string; body: string } {
  const name = bots.find((bot) => bot.id === alert.botId)?.name ?? UNNAMED_BOT;
  const template: string | undefined = ALERT_TEMPLATES[alert.kind];
  return { title: appName, body: (template ?? UNKNOWN_KIND_TEMPLATE).replace("{bot}", name) };
}
