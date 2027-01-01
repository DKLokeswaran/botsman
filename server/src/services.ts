import { mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { type Alert, type Approval, type Bot, type ChatMessage, type HostShellSetting, routineIdOfConversation, SERVER_STREAM, type StreamEvent } from "@botsman/protocol";
import type { Provider } from "@earendil-works/pi-ai";
import { type AlertText, type ApprovalNames, replyFailureText } from "./alerts/alert-text.ts";
import { AuthService } from "./auth/auth-service.ts";
import { BotActivityTracker } from "./bots/bot-activity.ts";
import { BotRegistry } from "./bots/bot-registry.ts";
import { BotService } from "./bots/bot-service.ts";
import { type Config, dataPaths } from "./config.ts";
import { Engine } from "./engine/engine.ts";
import { ApiError } from "./errors.ts";
import { ChatFeed } from "./events/chat-feed.ts";
import { StreamHub } from "./events/stream-hub.ts";
import { HostShell } from "./host/host-shell.ts";
import { MemoryFiles } from "./memory/memory-files.ts";
import { MemoryEdits } from "./memory/memory-edits.ts";
import { NotesStore } from "./notes/notes-store.ts";
import { ApprovalAlerts, approvalAlert } from "./permissions/approval-alerts.ts";
import { ApprovalStore } from "./permissions/approval-store.ts";
import { PermissionPolicy } from "./permissions/permission-policy.ts";
import { SealedCredentialStore } from "./providers/credential-store.ts";
import { ModelLists } from "./providers/model-lists.ts";
import { ModelSelectionStore } from "./providers/model-selection.ts";
import { ModelSync } from "./providers/model-sync.ts";
import { ProviderCatalog } from "./providers/provider-catalog.ts";
import { ProviderLogins } from "./providers/provider-logins.ts";
import type { FetchModelList } from "./providers/published-models.ts";
import { RoutineService, type RoutineServiceParts } from "./routines/routine-service.ts";
import { RoutineStore } from "./routines/routine-store.ts";
import { runRoutineTool } from "./routines/routine-tool.ts";
import { SandboxManager } from "./sandbox/sandbox-manager.ts";
import { UsageLog } from "./usage/usage-log.ts";
import { LatestRelease } from "./release/latest-release.ts";
import { openDatabase, readSetting, writeSetting, type Database } from "./store/database.ts";
import { AlertSettingsStore } from "./store/alert-settings.ts";
import { HostShellSettingStore } from "./store/host-shell-setting.ts";
import { SecretBox } from "./store/secret-box.ts";

export const ALERTS_STREAM = "alerts";

export type ServiceOptions = {
  // Extra model providers, such as the scripted test model.
  readonly extraProviders?: readonly { provider: Provider; methods: readonly ("api_key" | "oauth")[] }[];
  readonly cacheLifetimeMs?: number;
  readonly log?: (message: string) => void;
  // For tests: where model lists come from instead of pi.dev.
  readonly fetchModelList?: FetchModelList;
  // For tests: when routine timers fire, and how late a timer may be before its time counts as missed.
  readonly routineTiming?: Pick<RoutineServiceParts, "nextTime" | "lateLimitMs">;
};

type RoutineServiceInputs = Pick<RoutineServiceParts, "engine" | "publish" | "alert" | "log"> & {
  db: Database;
  registry: BotRegistry;
  catalog: ProviderCatalog;
  usage: UsageLog;
  timing: ServiceOptions["routineTiming"];
};

// Routines run on live bots, publish their changes, and log each run's usage.
function createRoutineService({ db, engine, registry, catalog, publish, alert, usage, log, timing }: RoutineServiceInputs): RoutineService {
  return new RoutineService({
    store: new RoutineStore(db),
    engine,
    liveBot: (botId) => registry.get(botId),
    liveBotIds: () => registry.list().map((bot) => bot.id),
    chatModel: (bot) => registry.chatSettings(bot).model,
    modelProblem: (model) => catalog.modelProblem(model),
    publish,
    alert,
    recordUsage: (botId, at, entry) => usage.record(botId, at, entry),
    log,
    ...timing,
  });
}

// The alerts stream and the owner's alert choices. A kind the owner turned off never reaches the stream.
function createAlerts(db: Database) {
  const alerts = new StreamHub<Alert>();
  const alertSettings = new AlertSettingsStore(db);
  const publishAlert = (alert: Alert) => {
    if (alertSettings.wants(alert.kind)) alerts.publish(ALERTS_STREAM, alert);
  };
  const alert = (kind: Alert["kind"], botId: string, refId: string, text: AlertText) => publishAlert({ id: randomUUID(), kind, botId, refId, ...text, createdAt: Date.now() });
  return { alerts, alertSettings, publishAlert, alert };
}

type ModelCatalogInputs = { db: Database; credentials: SealedCredentialStore; providersChanged: () => void; log: (message: string) => void; options: ServiceOptions };

// The model providers, and the sync that keeps their model lists up to date.
function createModelCatalog({ db, credentials, providersChanged, log, options }: ModelCatalogInputs) {
  const lists = new ModelLists(db);
  const selection = new ModelSelectionStore(db, providersChanged);
  const catalog = new ProviderCatalog(credentials, selection, lists, options.extraProviders);
  const modelSync = new ModelSync({ db, providers: catalog.builtIn, lists, selection, onChange: providersChanged, log, fetchList: options.fetchModelList });
  return { catalog, modelSync };
}

// The names alerts are worded with: a bot's, and for an approval its bot's and the routine's that asked. Routines are
// created after the services that alert, so they are reached when an alert is raised.
function alertNames(registry: BotRegistry, routines: () => RoutineService) {
  const bot = (botId: string) => registry.get(botId)?.name ?? botId;
  const approval = (request: Approval): ApprovalNames => {
    const routineId = routineIdOfConversation(request.conversation);
    return { bot: bot(request.botId), routine: routineId === undefined ? undefined : routines().nameOf(routineId) };
  };
  return { bot, approval };
}

// The usage log, and how a new reply's usage is logged: once, when it first appears, so replies already there at startup
// are not counted again.
function createUsageLog(db: Database) {
  const usage = new UsageLog(db);
  const logUsage = (botId: string, message: ChatMessage) => {
    if (message.type === "assistant" && message.usage !== null) usage.record(botId, message.at ?? Date.now(), message.usage);
  };
  return { usage, logUsage };
}

// Every server service, wired together. The HTTP layer and the tests both start from here.
export type Services = Awaited<ReturnType<typeof createServices>>;

export async function createServices(config: Config, options: ServiceOptions = {}) {
  const paths = dataPaths(config.dataDir);
  for (const dir of [config.dataDir, paths.userDir, paths.skillsDir, paths.botsDir, paths.workspacesDir]) mkdirSync(dir, { recursive: true, mode: 0o700 });
  const log = options.log ?? ((message: string) => console.log(message));
  const db = openDatabase(paths.serverDb);
  const box = SecretBox.fromFile(paths.secretKey);
  const hub = new StreamHub<StreamEvent>();
  const publish = (event: StreamEvent) => hub.publish(SERVER_STREAM, event);
  const { alerts, alertSettings, publishAlert, alert } = createAlerts(db);

  const registry = new BotRegistry(db);
  const memoryFiles = new MemoryFiles(paths.userDir, paths.botDir);
  const notes = new NotesStore(db, paths.botDir);
  const approvalStore = new ApprovalStore(db, Date.now, () => alertSettings.wants("approval"));
  const sandbox = new SandboxManager({ skillsDir: paths.skillsDir, agentsDir: path.join(config.homeDir, ".agents") });
  const { hostShell, hostShellSetting } = createHostShell(config, db, log);
  const providersChanged = () => publish({ type: "providers_changed" });
  const credentials = new SealedCredentialStore(db, box, providersChanged);
  const { catalog, modelSync } = createModelCatalog({ db, credentials, providersChanged, log, options });
  if (config.syncModels) modelSync.start();
  const auth = new AuthService(db, box.deriveKey("access-tokens"));

  const latestRelease = new LatestRelease();
  if (config.repository !== undefined && !config.preview) latestRelease.start(config.repository, config.track);

  const { usage, logUsage } = createUsageLog(db);
  const names = alertNames(registry, () => routines);
  const feed = new ChatFeed(hub, (botId) => approvalStore.pendingByCall(botId), (botId, failure) => alert("failure", botId, botId, replyFailureText(names.bot(botId), failure)), logUsage);
  const activity = new BotActivityTracker(db, (botId) => feed.messages(botId), (botId) => feed.working(botId), (line) => publish({ type: "activity", activity: line }));

  const memoryEdits = new MemoryEdits(memoryFiles);
  const policy = new PermissionPolicy(approvalStore, (bot, toolName, args) => memoryEdits.describe(bot, toolName, args), (approval: Approval) => {
    publish({ type: "approval", approval });
    if (approval.status === "pending") publishAlert(approvalAlert(approval, names.approval(approval)));
    feed.refreshLive(approval.botId);
  });
  const approvalAlerts = new ApprovalAlerts(approvalStore, () => alertSettings.wants("approval"), names.approval);
  const logins = new ProviderLogins(catalog, () => deviceId(db), (login) => publish({ type: "login", login }));

  // The engine calls into routines, which need the engine, so the engine reaches them through this late binding.
  const routineCalls: RoutineCalls = { service: undefined };
  const engine = createEngine({ paths, catalog, registry, sandbox, hostShell, hostShellSetting, policy, notes, memoryFiles, memoryEdits, feed, activity, log, cacheLifetimeMs: options.cacheLifetimeMs, routines: routineCalls });
  const routines = createRoutineService({ db, engine, registry, catalog, publish, alert, usage, log, timing: options.routineTiming });
  routineCalls.service = routines;
  const setHostShell = hostShellSwitch({ registry, sandbox, hostShell, hostShellSetting, engine, publish });
  const bots = createBotService({ config, paths, registry, memoryFiles, sandbox, engine, policy, feed, activity, publish, routines });

  return { config, paths, db, hub, alerts, approvalAlerts, auth, registry, bots, memoryFiles, notes, approvalStore, policy, sandbox, hostShellSetting, setHostShell, catalog, modelSync, logins, engine, feed, activity, alertSettings, usage, latestRelease, routines, publish, resumeBots: () => resumeBots(engine, registry, sandbox, routines, log), close: () => closeServices({ latestRelease, modelSync, policy, routines, engine, sandbox, db }) };
}

type ClosingParts = { latestRelease: LatestRelease; modelSync: ModelSync; policy: PermissionPolicy; routines: RoutineService; engine: Engine; sandbox: SandboxManager; db: Database };

// Stops every service in order: what runs in the background first, then the bots, and the database last.
async function closeServices({ latestRelease, modelSync, policy, routines, engine, sandbox, db }: ClosingParts): Promise<void> {
  latestRelease.stop();
  modelSync.stop();
  policy.shutDown();
  routines.shutDown();
  await engine.closeAll();
  sandbox.stopAll();
  db.close();
}

// Opens every bot's Harness, so work a crash interrupted resumes without waiting for a message, then gives routines
// their timers and lets interrupted runs carry on.
async function resumeBots(engine: Engine, registry: BotRegistry, sandbox: SandboxManager, routines: RoutineService, log: (message: string) => void): Promise<void> {
  if (!sandbox.status.ok) {
    log(`Bots are not running: ${sandbox.status.reason}`);
    return;
  }
  for (const bot of registry.list()) await engine.open(bot).catch((error) => log(`bot ${bot.id} failed to open: ${String(error)}`));
  await routines.resumeAll().catch((error) => log(`routines failed to resume: ${String(error)}`));
}

type RoutineCalls = { service: RoutineService | undefined };

type DataPaths = ReturnType<typeof dataPaths>;

type EngineParts = {
  paths: DataPaths;
  catalog: ProviderCatalog;
  registry: BotRegistry;
  sandbox: SandboxManager;
  hostShell: HostShell;
  hostShellSetting: HostShellSettingStore;
  policy: PermissionPolicy;
  notes: NotesStore;
  memoryFiles: MemoryFiles;
  memoryEdits: MemoryEdits;
  feed: ChatFeed;
  activity: BotActivityTracker;
  log: (message: string) => void;
  cacheLifetimeMs: number | undefined;
  routines: RoutineCalls;
};

// The engine, with each bot's settings, sandbox, permission checks, and memory tool wired in.
function createEngine(parts: EngineParts): Engine {
  const { paths, catalog, registry, sandbox, hostShell, hostShellSetting, policy, notes, memoryFiles, memoryEdits, feed, activity } = parts;
  return new Engine({
    models: catalog.models,
    sessionFile: (botId) => path.join(paths.botDir(botId), "session.sqlite"),
    currentBot: (botId) => registry.get(botId),
    chatSettings: (bot) => registry.chatSettings(bot),
    envFor: (bot) => sandbox.envFor({ botId: bot.id, folder: bot.folder, network: bot.network }),
    stopProcesses: (botId) => {
      sandbox.stop(botId);
      if (registry.mainBot()?.id === botId) hostShell.stop();
    },
    hostShell: { isOn: () => hostShellSetting.get().on, env: (signal) => hostShell.env(signal) },
    beforeTool: (check) => policy.beforeTool(check),
    memoryTool: {
      listNotes: (botId) => notes.list(botId),
      readNote: (botId, name) => notes.read(botId, name).content,
      writeNote: (botId, name, content) => void notes.write(botId, name, content),
      deleteNote: (botId, name) => notes.delete(botId, name),
      searchNotes: (botId, query) => notes.search(botId, query),
      readMemory: (botId) => memoryFiles.snapshot(botId),
      editMemory: (bot, file, content) => memoryEdits.apply(bot, file, content),
    },
    memorySnapshot: (botId) => memoryFiles.snapshot(botId),
    onView: (botId, view) => {
      feed.update(botId, view);
      activity.refresh(botId);
    },
    routineTimerFired: async (_botId, routineId, at, firedAt) => parts.routines.service?.timerFired(routineId, at, firedAt),
    routineTool: async (bot, args) => (parts.routines.service === undefined ? "Routines aren't ready yet." : runRoutineTool(parts.routines.service, bot, args)),
    log: parts.log,
    cacheLifetimeMs: parts.cacheLifetimeMs,
  });
}

// The main bot's shell on the server, and whether the owner has it turned on.
function createHostShell(config: Config, db: Database, log: (message: string) => void) {
  return { hostShell: new HostShell(config, log), hostShellSetting: new HostShellSettingStore(db) };
}

type HostShellParts = Pick<EngineParts, "registry" | "sandbox" | "hostShell" | "hostShellSetting"> & { engine: Engine; publish: (event: StreamEvent) => void };

// Turns the main bot's host shell on or off. Turning it off also ends the commands it is running, and the owner hears if
// that couldn't be confirmed.
function hostShellSwitch({ registry, sandbox, hostShell, hostShellSetting, engine, publish }: HostShellParts) {
  return async (setting: HostShellSetting): Promise<void> => {
    hostShellSetting.set(setting);
    const ended = setting.on || hostShell.stop();
    publish({ type: "host_shell", setting });
    const mainBot = registry.mainBot();
    if (mainBot !== undefined && sandbox.status.ok) await engine.configure(mainBot);
    if (!ended) throw new ApiError(500, "internal", "The host shell is off, but commands it started may still be running on the server.");
  };
}

type BotServiceParts = Pick<EngineParts, "paths" | "registry" | "memoryFiles" | "sandbox" | "policy" | "feed" | "activity"> & {
  config: Config;
  engine: Engine;
  publish: (event: StreamEvent) => void;
  routines: RoutineService;
};

// Bot storage, and what follows when a bot changes or is deleted: open chats, its sandbox, and the engine.
function createBotService(parts: BotServiceParts): BotService {
  const { config, paths, registry, memoryFiles, sandbox, engine, policy, feed, activity, publish, routines } = parts;
  return new BotService({
    registry,
    paths,
    homeDir: config.homeDir,
    dataDir: config.dataDir,
    backupDir: config.backupDir,
    memory: memoryFiles,
    lifecycle: {
      changed: async (bot: Bot, previous: Bot | undefined) => {
        publish({ type: "bot", bot });
        // A chat with no model of its own follows the bot's default, so open chats hear about the change.
        if (previous !== undefined) feed.settingsChanged(bot.id, registry.chatSettings(bot));
        if (previous !== undefined && previous.network !== bot.network) sandbox.stop(bot.id);
        if (sandbox.status.ok) await engine.configure(bot);
      },
      deleted: async (botId: string) => {
        routines.botDeleted(botId);
        policy.cancelAll(botId);
        await engine.close(botId);
        feed.forget(botId);
        activity.forget(botId);
        publish({ type: "bot_deleted", botId });
      },
    },
  });
}

// A stable id for this server, which some sign-ins send as the device id.
function deviceId(db: Database): string {
  const existing = readSetting(db, "device_id");
  if (existing !== undefined) return existing;
  const id = randomUUID();
  writeSetting(db, "device_id", id);
  return id;
}
