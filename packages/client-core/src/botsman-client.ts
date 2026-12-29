import {
  API,
  apiPath,
  type AlertSettings,
  type AlertSettingsUpdate,
  type Approval,
  type ApprovalAnswer,
  type Bot,
  type BotCreate,
  type BotUpdate,
  type DeviceSession,
  type DeviceSessionList,
  type FreeSpace,
  type Health,
  type HostShellSetting,
  type MemoryFile,
  type MemoryFileName,
  type MemoryFiles,
  type Note,
  type NoteInfo,
  type NoteList,
  type NoteSearchHit,
  type NoteSearchResult,
  type ModelInfo,
  type ModelList,
  type ModelSelectionUpdate,
  type Ok,
  type Provider,
  type ProviderList,
  type ProviderLogin,
  type Routine,
  type RoutineCreate,
  type RoutineList,
  type RoutineRun,
  type RoutineRunList,
  type RoutineUpdate,
  SERVER_STREAM,
  type ServerEvent,
  type ServerSnapshot,
  type UsageReport,
} from "@botsman/protocol";
import { ApiClient, type Fetch, NetworkError } from "./api-client.ts";
import { ChatController } from "./chat-controller.ts";
import { AlertsConnection, type AlertsConnectionOptions } from "./alerts-connection.ts";
import { CacheWriter, chatFromCache, chatToCache, type LocalCache, serverFromCache, serverToCache } from "./local-cache.ts";
import { ModelListCache } from "./model-list.ts";
import { applyServerEvent, applyServerSnapshot, emptyServerState, type ServerState, withLogin } from "./server-state.ts";
import { Session, type TokenStore } from "./session.ts";
import { Store } from "./store.ts";
import { type SocketLike, StreamConnection, type StreamMessage } from "./stream-connection.ts";

export type BotsmanClientOptions = {
  baseUrl: string;
  fetch: Fetch;
  createSocket: (url: string) => SocketLike;
  deviceName: string;
  // Leave out on the web dashboard, whose session lives in cookies.
  tokenStore?: TokenStore;
  newRequestId?: () => string;
  cache?: LocalCache;
};

// How long saving a model choice may take before it is cancelled.
const SELECTION_LIMIT_MS = 10_000;

// Everything an app needs from one Botsman server: the session, the live connection, and the state screens show.
export class BotsmanClient {
  readonly session: Session;
  readonly connection: StreamConnection;
  readonly server = new Store<ServerState>(emptyServerState);
  readonly modelList = new ModelListCache(() => this.models());
  readonly #api: ApiClient;
  readonly #createSocket: (url: string) => SocketLike;
  readonly #chats = new Map<string, ChatController>();
  readonly #newRequestId: () => string;
  #stopServerStream: (() => void) | undefined;
  #lastSelection: Promise<unknown> = Promise.resolve();
  readonly #cache: { store: LocalCache; writer: CacheWriter; prefix: string } | undefined;

  constructor(options: BotsmanClientOptions) {
    this.#api = new ApiClient({ baseUrl: options.baseUrl, fetch: options.fetch });
    this.session = new Session(options);
    this.#newRequestId = options.newRequestId ?? randomId;
    this.#createSocket = options.createSocket;
    this.#cache = options.cache === undefined ? undefined : { store: options.cache, writer: new CacheWriter(options.cache), prefix: `${this.#api.baseUrl}|` };
    this.connection = new StreamConnection({
      url: `${this.#api.baseUrl.replace(/^http/, "ws")}${API.socket}`,
      createSocket: options.createSocket,
      token: () => this.session.socketToken(),
      onUnauthorized: () => this.session.renew(),
    });
    this.session.state.subscribe(() => this.#followSession());
  }

  get baseUrl(): string {
    return this.#api.baseUrl;
  }

  health(): Promise<Health> {
    return this.#api.health();
  }

  chat(botId: string): ChatController {
    const known = this.#chats.get(botId);
    if (known !== undefined) return known;
    const chat = new ChatController(botId, this.session, this.connection, this.#newRequestId);
    this.#keepCached(`chat:${botId}`, chat.state, chatFromCache, chatToCache);
    this.#chats.set(botId, chat);
    return chat;
  }

  createBot(bot: BotCreate): Promise<Bot> {
    return this.session.request("POST", API.bots, bot);
  }

  updateBot(botId: string, change: BotUpdate): Promise<Bot> {
    return this.session.request("PATCH", apiPath(API.bot, { id: botId }), change);
  }

  deleteBot(botId: string): Promise<Ok> {
    return this.session.request("DELETE", apiPath(API.bot, { id: botId }));
  }

  answerApproval(approvalId: string, decision: ApprovalAnswer["decision"]): Promise<Approval> {
    return this.session.request("POST", apiPath(API.approvalAnswer, { id: approvalId }), { decision });
  }

  memory(botId: string): Promise<MemoryFiles> {
    return this.session.request("GET", apiPath(API.memory, { id: botId }));
  }

  // The owner's own edit to a memory file. Bots get the change with their next message.
  saveMemory(botId: string, file: MemoryFileName, content: string): Promise<MemoryFile> {
    return this.session.request("PUT", apiPath(API.memoryFile, { id: botId, file }), { content });
  }

  async notes(botId: string): Promise<NoteInfo[]> {
    return (await this.session.request<NoteList>("GET", apiPath(API.notes, { id: botId }))).notes;
  }

  async searchNotes(botId: string, query: string): Promise<NoteSearchHit[]> {
    return (await this.session.request<NoteSearchResult>("GET", `${apiPath(API.notesSearch, { id: botId })}?q=${encodeURIComponent(query)}`)).hits;
  }

  note(botId: string, name: string): Promise<Note> {
    return this.session.request("GET", apiPath(API.note, { id: botId, name }));
  }

  // Saves a note, and removes the old file when the owner renamed it. A new note or a new name never replaces
  // another note.
  async saveNote(botId: string, name: string, content: string, previousName?: string): Promise<Note> {
    const note = await this.session.request<Note>("PUT", apiPath(API.note, { id: botId, name }), { content, onlyNew: name !== previousName });
    if (previousName !== undefined && previousName !== name) await this.deleteNote(botId, previousName);
    return note;
  }

  deleteNote(botId: string, name: string): Promise<Ok> {
    return this.session.request("DELETE", apiPath(API.note, { id: botId, name }));
  }

  async providers(): Promise<Provider[]> {
    return (await this.session.request<ProviderList>("GET", API.providers)).providers;
  }

  saveApiKey(providerId: string, key: string): Promise<Ok> {
    return this.session.request("PUT", apiPath(API.providerKey, { id: providerId }), { key });
  }

  disconnectProvider(providerId: string): Promise<Ok> {
    return this.session.request("DELETE", apiPath(API.provider, { id: providerId }));
  }

  // Starts a browser sign-in on the server. Its steps then arrive on the server stream.
  async startLogin(providerId: string): Promise<ProviderLogin> {
    return this.#keepLogin(await this.session.request<ProviderLogin>("POST", apiPath(API.providerLogin, { id: providerId })));
  }

  // Later steps arrive on the server stream, which can be ahead of these answers, so they don't replace what it sent.
  answerLogin(loginId: string, promptId: string, value: string): Promise<ProviderLogin> {
    return this.session.request<ProviderLogin>("POST", apiPath(API.providerLoginAnswer, { loginId }), { promptId, value });
  }

  cancelLogin(loginId: string): Promise<ProviderLogin> {
    return this.session.request<ProviderLogin>("POST", apiPath(API.providerLoginCancel, { loginId }));
  }

  // Keeps a sign-in's first copy, unless the stream already brought a newer one.
  #keepLogin(login: ProviderLogin): ProviderLogin {
    this.server.update((state) => (state.logins[login.id] === undefined ? withLogin(state, login) : state));
    return login;
  }

  // Selects and unselects models of one provider for the pickers, and sets whether its new models are selected. Each
  // save waits for the one before it, so the server ends with the owner's last choice.
  selectModels(providerId: string, change: ModelSelectionUpdate): Promise<Ok> {
    const save = this.#lastSelection.then(() => this.#saveSelection(providerId, change));
    this.#lastSelection = save.catch(() => undefined);
    return save;
  }

  // Gives up on a save that hangs, also while the session renews first, so it doesn't hold up the next one.
  async #saveSelection(providerId: string, change: ModelSelectionUpdate): Promise<Ok> {
    const limit = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tooLong = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new NetworkError(new Error("The save took too long")));
        limit.abort();
      }, SELECTION_LIMIT_MS);
    });
    try {
      return await Promise.race([this.session.request<Ok>("PATCH", apiPath(API.providerModels, { id: providerId }), change, limit.signal), tooLong]);
    } finally {
      clearTimeout(timer);
    }
  }

  // Models from every connected provider, selected or not.
  async models(): Promise<ModelInfo[]> {
    return (await this.session.request<ModelList>("GET", API.models)).models;
  }

  // Free space on the disk that would hold a folder, and whether the server accepts that folder. No path means the default.
  freeSpace(path: string): Promise<FreeSpace> {
    const query = path.trim() === "" ? "" : `?path=${encodeURIComponent(path.trim())}`;
    return this.session.request("GET", `${API.freeSpace}${query}`);
  }

  async sessions(): Promise<DeviceSession[]> {
    return (await this.session.request<DeviceSessionList>("GET", API.sessions)).sessions;
  }

  // Signs another device out. It loses its access within a minute.
  revokeSession(sessionId: string): Promise<Ok> {
    return this.session.request("DELETE", apiPath(API.session, { id: sessionId }));
  }

  // Spending over the last `days` days, by day and by bot, with days on this device's clock.
  usage(days: number): Promise<UsageReport> {
    return this.session.request("GET", `${API.usage}?days=${days}&tzOffset=${new Date().getTimezoneOffset()}`);
  }

  async routines(botId?: string): Promise<Routine[]> {
    const query = botId === undefined ? "" : `?botId=${encodeURIComponent(botId)}`;
    return (await this.session.request<RoutineList>("GET", `${API.routines}${query}`)).routines;
  }

  createRoutine(routine: RoutineCreate): Promise<Routine> {
    return this.session.request("POST", API.routines, routine);
  }

  updateRoutine(routineId: string, change: RoutineUpdate): Promise<Routine> {
    return this.session.request("PATCH", apiPath(API.routine, { id: routineId }), change);
  }

  pauseRoutine(routineId: string): Promise<Routine> {
    return this.session.request("POST", apiPath(API.routinePause, { id: routineId }));
  }

  resumeRoutine(routineId: string): Promise<Routine> {
    return this.session.request("POST", apiPath(API.routineResume, { id: routineId }));
  }

  // Starts a run straight away, whatever the routine's status. The server refuses while a run is going.
  runRoutine(routineId: string): Promise<RoutineRun> {
    return this.session.request("POST", apiPath(API.routineRun, { id: routineId }));
  }

  // Deletes a routine and its history, and stops a run in progress.
  deleteRoutine(routineId: string): Promise<Ok> {
    return this.session.request("DELETE", apiPath(API.routine, { id: routineId }));
  }

  // A routine's runs, newest first.
  async routineRuns(routineId: string): Promise<RoutineRun[]> {
    return (await this.session.request<RoutineRunList>("GET", apiPath(API.routineRuns, { id: routineId }))).runs;
  }

  // Follows the alerts stream while the app is open, for apps that notify from the page itself.
  followAlerts(hears: Pick<AlertsConnectionOptions, "onAlert" | "onWaiting">): () => void {
    const alerts = new AlertsConnection({
      url: `${this.#api.baseUrl.replace(/^http/, "ws")}${API.alertsSocket}`,
      createSocket: this.#createSocket,
      token: () => this.session.socketToken(),
      ...hears,
    });
    alerts.start();
    return () => alerts.stop();
  }

  // Turns alert kinds on or off for every device. The server stream brings the result to every open app.
  updateAlertSettings(change: AlertSettingsUpdate): Promise<AlertSettings> {
    return this.session.request("PATCH", API.alertSettings, change);
  }

  // Gives the main bot a shell on the server, or takes it away. The server stream brings the result to every open app.
  setHostShell(on: boolean): Promise<HostShellSetting> {
    return this.session.request("PUT", API.hostShell, { on } satisfies HostShellSetting);
  }

  // The connection runs while the owner is signed in, and stops when they sign out.
  #followSession(): void {
    if (this.session.state.get().status === "signed_in") return this.#goOnline();
    this.#stopServerStream?.();
    this.#stopServerStream = undefined;
    this.connection.stop();
    this.server.set(emptyServerState);
    this.modelList.clear();
    this.#cache?.writer.cancelAll();
    void this.#cache?.store.clear().catch(() => undefined);
  }

  // Fills a store from the device's cache while it is still loading, then saves it again after each change.
  #keepCached<T extends { status: string }>(name: string, store: Store<T>, restore: (state: T, text: string | undefined) => T, save: (state: T) => string): void {
    const cache = this.#cache;
    if (cache === undefined) return;
    const key = cache.prefix + name;
    void cache.store.get(key).then((text) => store.update((state) => restore(state, text)), () => undefined);
    store.subscribe(() => store.get().status === "ready" && cache.writer.saveLater(key, () => save(store.get())));
  }

  #goOnline(): void {
    if (this.#stopServerStream === undefined) this.#keepCached("server", this.server, serverFromCache, serverToCache);
    this.#stopServerStream ??= this.connection.subscribe(SERVER_STREAM, (message) => this.#receive(message));
    this.connection.start();
  }

  #receive(message: StreamMessage): void {
    if (changesModelList(message)) void this.modelList.refresh();
    if (message.type === "snapshot") return this.server.update((state) => applyServerSnapshot(state, message.snapshot as ServerSnapshot));
    const events = message.type === "catchup" ? message.events.map((item) => item.event) : [message.event];
    this.server.update((state) => events.reduce((next, event) => applyServerEvent(next, event as ServerEvent), state));
  }
}

// A snapshot or catch-up means the app has just connected, so what it holds can be old. While connected, the server says
// when a provider or its selected models change.
function changesModelList(message: StreamMessage): boolean {
  return message.type !== "event" || (message.event as ServerEvent).type === "providers_changed";
}

// A request id only has to differ from the app's other recent sends, so a runtime without `crypto.randomUUID`,
// such as React Native's, makes one from the time and a random number.
function randomId(): string {
  const crypto = globalThis.crypto as { randomUUID?: () => string } | undefined;
  return crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}
