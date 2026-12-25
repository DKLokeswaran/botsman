import { isThemeMode, type ThemeMode } from "./theme-mode.ts";
import { isReleaseTrack, type ReleaseTrack, type Tokens } from "@botsman/protocol";
import type { TokenStore } from "./session.ts";

// A device's own key-value storage. Each app passes its own; client-core decides the keys and what goes in them.
export type DeviceStorage = {
  get(key: string): Promise<string | undefined>;
  // A storage that can read at once, such as the browser's, also answers here, so the first draw can use what was saved.
  getNow?(key: string): string | undefined;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
};

export const STORAGE_KEYS = { server: "botsman.server", tokens: "botsman.tokens", theme: "botsman.theme", track: "botsman.track" } as const;

export type SavedServer = { load(): Promise<string | undefined>; save(address: string): Promise<void>; clear(): Promise<void> };

export type SavedTrack = { load(): Promise<ReleaseTrack>; save(track: ReleaseTrack): Promise<void> };

// The session's tokens, kept as JSON.
export function tokenStoreIn(storage: DeviceStorage): TokenStore {
  return {
    load: async () => {
      const stored = await storage.get(STORAGE_KEYS.tokens);
      return stored === undefined ? undefined : (JSON.parse(stored) as Tokens);
    },
    save: (tokens) => storage.set(STORAGE_KEYS.tokens, JSON.stringify(tokens)),
    clear: () => storage.remove(STORAGE_KEYS.tokens),
  };
}

// The server address from last time.
export function savedServerIn(storage: DeviceStorage): SavedServer {
  return {
    load: () => storage.get(STORAGE_KEYS.server),
    save: (address) => storage.set(STORAGE_KEYS.server, address),
    clear: () => storage.remove(STORAGE_KEYS.server),
  };
}

// The release track this app follows. Anything unreadable or unknown counts as stable, and a failed save is dropped: the
// choice still applies until the app restarts.
export function savedTrackIn(storage: DeviceStorage): SavedTrack {
  return {
    load: async () => {
      const stored = await storage.get(STORAGE_KEYS.track).catch(() => undefined);
      return isReleaseTrack(stored) ? stored : "stable";
    },
    save: (track) => storage.set(STORAGE_KEYS.track, track).catch(() => undefined),
  };
}

// This device's theme choice. Anything unreadable or unknown counts as System.
export async function loadThemeMode(storage: DeviceStorage): Promise<ThemeMode> {
  return themeModeFrom(await storage.get(STORAGE_KEYS.theme).catch(() => undefined));
}

// The theme choice when the storage can read at once, and System when it can only read later or can't read.
export function themeModeNow(storage: DeviceStorage): ThemeMode {
  try {
    return themeModeFrom(storage.getNow?.(STORAGE_KEYS.theme));
  } catch {
    return "system";
  }
}

function themeModeFrom(value: string | undefined): ThemeMode {
  return isThemeMode(value) ? value : "system";
}

// Saves the theme choice. A failed save is dropped: the choice still applies until the app restarts.
export async function saveThemeMode(storage: DeviceStorage, mode: ThemeMode): Promise<void> {
  await storage.set(STORAGE_KEYS.theme, mode).catch(() => undefined);
}
