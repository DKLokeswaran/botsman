import { isNightlyVersion, type ReleaseTrack, TRACK_RELEASES } from "@botsman/protocol";

const CHECK_EVERY_MS = 24 * 3_600_000;
const REQUEST_TIMEOUT_MS = 30_000;

type FindVersion = (repository: string, track: ReleaseTrack) => Promise<string | undefined>;

// The version in the server manifest the repo publishes for a track. A fork's server reads the fork's own manifest.
async function publishedServerVersion(repository: string, track: ReleaseTrack): Promise<string | undefined> {
  const response = await fetch(`https://github.com/${repository}/releases/download/${TRACK_RELEASES[track]}/server.json`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  return response.ok ? manifestVersion(await response.json(), track) : undefined;
}

// The version a track's server manifest names, or undefined when it names none. Only the nightly track offers nightly
// builds, and it offers stable releases too.
export function manifestVersion(manifest: unknown, track: ReleaseTrack): string | undefined {
  const version = (manifest as { version?: unknown } | null)?.version;
  if (typeof version !== "string") return undefined;
  const offered = /^\d+\.\d+\.\d+$/.test(version) || (track === "nightly" && isNightlyVersion(version));
  return offered ? version : undefined;
}

// The newest server version on the server's track, checked at startup and then once a day. A failed check, for example
// with no network, keeps the last answer.
export class LatestRelease {
  #version: string | undefined;
  #timer: ReturnType<typeof setInterval> | undefined;
  readonly #findVersion: FindVersion;

  constructor(findVersion: FindVersion = publishedServerVersion) {
    this.#findVersion = findVersion;
  }

  get version(): string | undefined {
    return this.#version;
  }

  start(repository: string, track: ReleaseTrack): void {
    void this.check(repository, track);
    this.#timer = setInterval(() => void this.check(repository, track), CHECK_EVERY_MS);
    this.#timer.unref();
  }

  async check(repository: string, track: ReleaseTrack): Promise<void> {
    try {
      this.#version = (await this.#findVersion(repository, track)) ?? this.#version;
    } catch {
      // The next check tries again.
    }
  }

  stop(): void {
    clearInterval(this.#timer);
  }
}
