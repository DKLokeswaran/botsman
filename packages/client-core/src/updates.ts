import { compareVersions, type ProtocolRange, protocolFit, type ReleaseTrack } from "@botsman/protocol";
import type { SavedTrack } from "./device-storage.ts";
import { nightlyFeed } from "./release-track.ts";

export { compareVersions } from "@botsman/protocol";
import { Store } from "./store.ts";

// What a feed says about its newest build. Each app reads it from the release that holds its track's manifests.
export type UpdateManifest = { version: string; protocol: number };

// The newest build an app found, with the way to install it.
export type AvailableBuild = UpdateManifest & { install(): Promise<void> };

// What each app supplies to update itself: Tauri's updater on Windows, a download and install on Android.
// The web dashboard has none, because it comes with the server.
export type AppUpdater = {
  // The address of the manifest the app was built to read: the stable track's, or the preview feed's.
  feed: string;
  installedVersion(): Promise<string>;
  latest(feed: string): Promise<AvailableBuild | undefined>;
};

export type UpdateState =
  | { status: "none" }
  // A newer build exists, but it needs a newer server than the connected one.
  | { status: "needs_server" }
  | { status: "available"; version: string }
  | { status: "installing"; version: string }
  | { status: "failed"; version: string; error: string };

// What to do with the build a feed holds. It is offered when it is newer than the installed one and the connected
// server speaks its protocol. With no server yet, any newer build is offered.
export function offerFor(manifest: UpdateManifest | undefined, installedVersion: string, server: ProtocolRange | undefined): "available" | "needs_server" | "none" {
  if (manifest === undefined || compareVersions(manifest.version, installedVersion) <= 0) return "none";
  const fit = server === undefined ? "fits" : protocolFit(manifest.protocol, server);
  if (fit === "update_server") return "needs_server";
  return fit === "fits" ? "available" : "none";
}

// What settings shows about this app's version: the installed one, whether a check is running, when the last one
// finished, and why the last one failed.
export type UpdateInfo = { installed: string | undefined; checking: boolean; checkedAt: number | undefined; error: string | undefined };

const RECHECK_EVERY_MS = 6 * 3_600_000;

// Looks for a newer build of the app and installs it when the owner asks. It checks when the app connects, again
// every six hours while it runs, and whenever the owner asks.
export class UpdateChecker {
  readonly state = new Store<UpdateState>({ status: "none" });
  readonly info = new Store<UpdateInfo>({ installed: undefined, checking: false, checkedAt: undefined, error: undefined });
  // The version the owner answered "Not now" to, so the dialog doesn't ask again until a newer one appears.
  readonly declined = new Store<string | undefined>(undefined);
  // The track this app follows, which the owner chooses in settings.
  readonly track = new Store<ReleaseTrack>("stable");
  // The nightly track's manifest, or undefined for an app with no tracks to choose from.
  readonly #nightlyFeed: string | undefined;
  readonly #updater: AppUpdater;
  readonly #savedTrack: SavedTrack | undefined;
  readonly #trackLoaded: Promise<void>;
  #offered: AvailableBuild | undefined;
  #server: ProtocolRange | undefined;
  #timer: ReturnType<typeof setInterval> | undefined;

  constructor(updater: AppUpdater, savedTrack?: SavedTrack) {
    this.#updater = updater;
    this.#savedTrack = savedTrack;
    this.#nightlyFeed = nightlyFeed(updater.feed);
    this.#trackLoaded = this.#loadTrack();
    void updater.installedVersion().then((installed) => this.info.update((info) => ({ ...info, installed })), () => undefined);
  }

  get hasTracks(): boolean {
    return this.#nightlyFeed !== undefined;
  }

  // Checks against the connected server's protocol range, and keeps checking every six hours.
  async check(server: ProtocolRange | undefined): Promise<void> {
    this.#server = server;
    this.#timer ??= setInterval(() => void this.checkNow(), RECHECK_EVERY_MS);
    await this.checkNow();
  }

  // A check the owner asks for. One that fails, for example with no network, keeps any offer it had and says why.
  async checkNow(): Promise<void> {
    if (this.#busy) return;
    this.info.update((info) => ({ ...info, checking: true, error: undefined }));
    try {
      await this.#trackLoaded;
      const [build, installed] = await Promise.all([this.#updater.latest(this.#feed), this.#updater.installedVersion()]);
      const offer = offerFor(build, installed, this.#server);
      this.#offered = offer === "available" ? build : undefined;
      this.state.set(this.#offered === undefined ? { status: offer === "needs_server" ? offer : "none" } : { status: "available", version: this.#offered.version });
      this.info.set({ installed, checking: false, checkedAt: Date.now(), error: undefined });
    } catch (error) {
      this.info.update((info) => ({ ...info, checking: false, error: error instanceof Error ? error.message : "Couldn't check for updates" }));
    }
  }

  // Moves the app to another track, drops what the old track offered, and looks for a build on the new one. It does
  // nothing during a check or an install, when settings turns the choice off.
  async chooseTrack(track: ReleaseTrack): Promise<void> {
    await this.#trackLoaded;
    if (this.#busy || track === this.track.get()) return;
    this.track.set(track);
    void this.#savedTrack?.save(track);
    this.#offered = undefined;
    this.state.set({ status: "none" });
    await this.checkNow();
  }

  notNow(): void {
    const state = this.state.get();
    if (state.status === "available") this.declined.set(state.version);
  }

  async install(): Promise<void> {
    const build = this.#offered;
    if (build === undefined) return;
    this.state.set({ status: "installing", version: build.version });
    try {
      await build.install();
    } catch (error) {
      this.state.set({ status: "failed", version: build.version, error: error instanceof Error ? error.message : "The update couldn't be installed" });
    }
  }

  get #busy(): boolean {
    return this.state.get().status === "installing" || this.info.get().checking;
  }

  // The manifest of the track the app follows.
  get #feed(): string {
    return this.track.get() === "nightly" ? (this.#nightlyFeed ?? this.#updater.feed) : this.#updater.feed;
  }

  async #loadTrack(): Promise<void> {
    if (this.#savedTrack !== undefined) this.track.set(await this.#savedTrack.load());
  }
}

// An update as the dialog and the notice show it. `install` is the button's label, undefined while the update installs.
export type UpdateView = { title: string; message: string; notice: string; error: string | undefined; install: string | undefined };

// What to show for an update, or undefined when there is none. `installingNote` is what the app's platform does while
// it installs.
export function updateView(state: UpdateState, installed: string | undefined, installingNote: string): UpdateView | undefined {
  if (state.status === "none" || state.status === "needs_server") return undefined;
  if (state.status === "installing") return { title: "Installing", message: `Installing ${state.version}. ${installingNote}`, notice: `Installing ${state.version}…`, error: undefined, install: undefined };
  const notice = `Version ${state.version} is ready to install.`;
  const current = installed === undefined ? "" : ` You're on ${installed}.`;
  const failed = state.status === "failed";
  return { title: "Update available", message: notice + current, notice, error: failed ? state.error : undefined, install: failed ? "Try again" : "Install" };
}

// What the screen that blocks the app says, by the side the owner has to update.
export const UPDATE_NEEDED = {
  update_app: { title: "Update the app", lede: "This app is too old for your server. Install the newest version of the app, then open it again." },
  update_server: { title: "Update the server", lede: "Your server is older than this app. Update the server, then try again." },
} as const;

// The version line in settings, such as "Botsman 0.1.6 · Up to date".
export function versionLine(appName: string, info: UpdateInfo, state: UpdateState): string {
  const name = info.installed === undefined ? appName : `${appName} ${info.installed}`;
  if (info.checking) return `${name} · Checking for updates…`;
  if (info.error !== undefined) return `${name} · Couldn't check: ${info.error}`;
  if (state.status === "needs_server") return `${name} · A newer version is available, but your server needs updating first`;
  if (state.status !== "none") return `${name} · Version ${state.version} is available`;
  if (info.checkedAt === undefined) return name;
  return `${name} · Up to date, checked at ${new Date(info.checkedAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
}

// Whether the "Update available" dialog should ask: a build is ready, or installing or failed, and the owner hasn't
// said "Not now" to this version.
export function asksToUpdate(state: UpdateState, declined: string | undefined): boolean {
  return state.status !== "none" && state.status !== "needs_server" && !(state.status === "available" && state.version === declined);
}
