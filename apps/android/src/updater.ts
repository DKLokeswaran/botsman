import type { AppUpdater, UpdateManifest } from "@botsman/client-core";
import Constants from "expo-constants";
import { BotsmanUpdates } from "../modules/botsman-updates";
import { APP_NAME } from "./app-name";

type AndroidManifest = UpdateManifest & { url: string; sha256: string };

// Updates the app from the repo's releases: read the manifest, download the APK, check its digest, and install.
export const updater: AppUpdater = {
  // Where the newest Android build is announced. A fork sets its own address in app.json.
  feed: String(Constants.expoConfig?.extra?.updateManifestUrl ?? ""),
  installedVersion: async () => BotsmanUpdates.installedVersion(),
  latest: async (feed) => {
    const manifest = await readManifest(feed);
    return manifest === undefined ? undefined : { version: manifest.version, protocol: manifest.protocol, install: () => install(manifest) };
  },
};

async function readManifest(feed: string): Promise<AndroidManifest | undefined> {
  if (feed === "") return undefined;
  const response = await fetch(feed, { headers: { "cache-control": "no-cache" } });
  return response.ok ? ((await response.json()) as AndroidManifest) : undefined;
}

// Android asks the owner once to let this app install builds. Until they do, the install opens that setting.
async function install(manifest: AndroidManifest): Promise<void> {
  if (!BotsmanUpdates.canInstall()) {
    BotsmanUpdates.openInstallSettings();
    throw new Error(`Allow ${APP_NAME} to install apps, then press Install again.`);
  }
  await BotsmanUpdates.downloadAndInstall(manifest.url, manifest.sha256);
}
