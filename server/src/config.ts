import { homedir } from "node:os";
import path from "node:path";
import { isReleaseTrack, type ReleaseTrack } from "@botsman/protocol";
import { PRODUCT, programPath } from "./release/product.ts";

export type Config = {
  readonly dataDir: string;
  readonly homeDir: string;
  readonly host: string;
  readonly port: number;
  readonly trustProxy: readonly string[];
  readonly tls?: { readonly certFile: string; readonly keyFile: string };
  readonly backupDir: string;
  readonly backupHour: number;
  readonly backupKeep: number;
  readonly scriptModel: boolean;
  // Whether the model lists are kept in step with pi.dev.
  readonly syncModels: boolean;
  readonly dashboardDir: string;
  // The only variables of the server that the main bot's host commands see.
  readonly hostShellEnv: Readonly<Record<string, string>>;
  // Where the installed server came from, for /api/health. A server run from a checkout has none of these.
  readonly repository: string | undefined;
  readonly commit: string | undefined;
  readonly branch: string | undefined;
  // A preview server runs a branch under test next to the real server, and never looks for releases.
  readonly preview: boolean;
  // Which releases the server looks for.
  readonly track: ReleaseTrack;
};

// The dashboard of an installed server, or where `pnpm --filter @botsman/web build` writes it in a checkout.
const BUILT_DASHBOARD = programPath("dashboard") ?? path.join(import.meta.dirname, "..", "..", "apps", "web", "dist");

// Paths inside the data folder, as laid out in docs/decisions/overview.md.
export function dataPaths(dataDir: string) {
  return {
    serverDb: path.join(dataDir, "server.db"),
    secretKey: path.join(dataDir, "secret.key"),
    userDir: path.join(dataDir, "user"),
    skillsDir: path.join(dataDir, "skills"),
    botsDir: path.join(dataDir, "bots"),
    workspacesDir: path.join(dataDir, "workspaces"),
    botDir: (botId: string) => path.join(dataDir, "bots", botId),
    defaultWorkspace: (botId: string) => path.join(dataDir, "workspaces", botId),
  };
}

// Reads settings from environment variables, with the documented defaults.
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const home = homedir();
  const dataDir = path.resolve(env.BOTSMAN_DATA_DIR ?? path.join(home, ".botsman"));
  return {
    dataDir,
    homeDir: home,
    host: env.BOTSMAN_HOST ?? "127.0.0.1",
    port: integerSetting(env, "BOTSMAN_PORT", 7600, 0, 65_535),
    trustProxy: (env.BOTSMAN_TRUST_PROXY ?? "127.0.0.1,::1").split(",").map((entry) => entry.trim()).filter(Boolean),
    tls: tlsFromEnv(env),
    backupDir: path.resolve(env.BOTSMAN_BACKUP_DIR ?? path.join(home, ".botsman-backups")),
    backupHour: integerSetting(env, "BOTSMAN_BACKUP_HOUR", 3, 0, 23),
    backupKeep: integerSetting(env, "BOTSMAN_BACKUP_KEEP", 7, 1, 365),
    scriptModel: env.BOTSMAN_SCRIPT_MODEL === "1",
    syncModels: env.BOTSMAN_SYNC_MODELS !== "0",
    dashboardDir: path.resolve(env.BOTSMAN_DASHBOARD_DIR ?? BUILT_DASHBOARD),
    hostShellEnv: hostShellEnv(env),
    repository: PRODUCT?.repository,
    commit: PRODUCT?.commit,
    branch: PRODUCT?.branch,
    preview: env.BOTSMAN_PREVIEW === "1",
    track: trackFromEnv(env),
  };
}

const HOST_SHELL_VARIABLES = ["USER", "LOGNAME", "LANG", "XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS"];

// What host commands take from the server's environment: who the account is, its language, and how to reach systemd.
export function hostShellEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  return Object.fromEntries(HOST_SHELL_VARIABLES.flatMap((name) => (env[name] === undefined ? [] : [[name, env[name]]])));
}

// A whole-number setting within its range; anything else stops startup with the reason.
function integerSetting(env: NodeJS.ProcessEnv, name: string, fallback: number, min: number, max: number): number {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${name} must be a whole number from ${min} to ${max}; got "${raw}"`);
  return value;
}

// The release track, stable unless set. A misspelled one stops startup, so a server never follows the wrong track unnoticed.
function trackFromEnv(env: NodeJS.ProcessEnv): ReleaseTrack {
  const value = env.BOTSMAN_TRACK || "stable";
  if (!isReleaseTrack(value)) throw new Error(`BOTSMAN_TRACK must be stable or nightly; got "${value}"`);
  return value;
}

function tlsFromEnv(env: NodeJS.ProcessEnv): Config["tls"] {
  if (!env.BOTSMAN_TLS_CERT || !env.BOTSMAN_TLS_KEY) return undefined;
  return { certFile: env.BOTSMAN_TLS_CERT, keyFile: env.BOTSMAN_TLS_KEY };
}
