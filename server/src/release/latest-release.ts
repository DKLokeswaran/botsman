const CHECK_EVERY_MS = 24 * 3_600_000;
const REQUEST_TIMEOUT_MS = 30_000;

// The version in the repo's published server manifest. A fork's server reads the fork's own manifest.
async function publishedServerVersion(repository: string): Promise<string | undefined> {
  const response = await fetch(`https://github.com/${repository}/releases/download/updates/server.json`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  return response.ok ? manifestVersion(await response.json()) : undefined;
}

// The release version a server manifest names, or undefined when it names none.
export function manifestVersion(manifest: unknown): string | undefined {
  const version = (manifest as { version?: unknown } | null)?.version;
  return typeof version === "string" && /^\d+\.\d+\.\d+$/.test(version) ? version : undefined;
}

// The newest server release, checked at startup and then once a day. A failed check, for example with no network,
// keeps the last answer.
export class LatestRelease {
  #version: string | undefined;
  #timer: ReturnType<typeof setInterval> | undefined;
  readonly #findVersion: (repository: string) => Promise<string | undefined>;

  constructor(findVersion: (repository: string) => Promise<string | undefined> = publishedServerVersion) {
    this.#findVersion = findVersion;
  }

  get version(): string | undefined {
    return this.#version;
  }

  start(repository: string): void {
    void this.check(repository);
    this.#timer = setInterval(() => void this.check(repository), CHECK_EVERY_MS);
    this.#timer.unref();
  }

  async check(repository: string): Promise<void> {
    try {
      this.#version = (await this.#findVersion(repository)) ?? this.#version;
    } catch {
      // The next check tries again.
    }
  }

  stop(): void {
    clearInterval(this.#timer);
  }
}
