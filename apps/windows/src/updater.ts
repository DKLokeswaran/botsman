import type { AppUpdater } from "@botsman/pc-ui";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { Update } from "@tauri-apps/plugin-updater";
import tauriConfig from "../src-tauri/tauri.conf.json" with { type: "json" };

// Updates the app through Tauri's updater, which refuses a build whose signature doesn't match the app's public key.
// The app closes while the installer runs. Tauri lets only Rust pick the manifest, so the check is the app's own command.
export const updater: AppUpdater = {
  feed: tauriConfig.plugins.updater.endpoints[0] ?? "",
  installedVersion: () => getVersion(),
  latest: async (feed) => {
    const found = await invoke<ConstructorParameters<typeof Update>[0] | null>("check_for_update", { feed });
    if (found === null) return undefined;
    const update = new Update(found);
    const protocol = Number(update.rawJson.protocol ?? 0);
    return { version: update.version, protocol, install: () => update.downloadAndInstall() };
  },
};
