import type { Alert, AlertsServerMessage, Bot } from "@botsman/protocol";
import { ALERTS_CONNECTION } from "@botsman/protocol";
import type { SocketLike } from "./stream-connection.ts";

const { firstRetryMs, longestRetryMs, pingEveryMs, pongWithinMs } = ALERTS_CONNECTION;

export type AlertsConnectionOptions = {
  url: string;
  createSocket: (url: string) => SocketLike;
  token: () => Promise<string>;
  onAlert: (alert: Alert) => void;
  // Hears the ids of every approval that still waits, on each connect and whenever one is settled.
  onWaiting: (approvalIds: readonly string[]) => void;
};

// Follows the alerts stream while an app is open. After a drop it sends where it left off, so missed alerts arrive
// once; after a reset only the approvals that still wait arrive. The first connect's catch-up is not passed on, since
// the app shows what already waits on its own screens.
export class AlertsConnection {
  readonly #options: AlertsConnectionOptions;
  #position = { epoch: "", seq: 0 };
  #quiet = false;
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
    // Only the first connect has no place in the stream, and its catch-up is what the app already shows.
    this.#quiet = this.#position.epoch === "";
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
    if (message.type === "ready") [this.#retryMs, this.#quiet] = [firstRetryMs, false];
    if (message.type === "alert" || message.type === "reset") {
      this.#retryMs = firstRetryMs;
      this.#position = { epoch: message.epoch, seq: message.seq };
    }
    if (message.type === "waiting") this.#options.onWaiting(message.approvalIds);
    if (message.type === "alert" && !this.#quiet) this.#options.onAlert(message.alert);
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


// How a notification words an alert, titled with the app's name.
export function alertText(appName: string, alert: Alert, bots: readonly Pick<Bot, "id" | "name">[]): { title: string; body: string } {
  const name = bots.find((bot) => bot.id === alert.botId)?.name ?? ALERTS_CONNECTION.unnamedBot;
  const template: string | undefined = ALERT_TEMPLATES[alert.kind];
  return { title: appName, body: (template ?? ALERTS_CONNECTION.unknownKindTemplate).replace("{bot}", name) };
}

// The bot whose chat a link such as `botsman://chat/<bot id>` opens. Preview apps use another scheme, so any is taken.
export function chatLinkBotId(link: string): string | undefined {
  return /^[a-z][a-z0-9+.-]*:\/\/chat\/([\w-]+)\/?$/i.exec(link)?.[1];
}
