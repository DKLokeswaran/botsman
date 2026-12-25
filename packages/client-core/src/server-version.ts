import { compareVersions, type Health, REPOSITORY_PATTERN, TRACK_RELEASES } from "@botsman/protocol";

// Where a server that doesn't say which repo it came from gets its releases.
const DEFAULT_REPOSITORY = "DKLokeswaran/botsman";

// What the apps tell the owner to run on the server. The apps can't update a server themselves. `release` compares the
// installed version with a newer release, and is undefined when the server knows of none.
export type ServerUpdateSteps = { release: { title: string; installed: string; latest: string } | undefined; text: string; command: string };

// The connected server's version as settings shows it, such as "Installed: 0.2.0", "Installed: 0.2.0 · Nightly track", or,
// for a preview server, "Installed: 0.2.0 · Preview of fix-login at abc1234".
export function serverVersionLine(health: Health): string {
  const line = `Installed: ${health.version}`;
  if (health.preview !== true) return health.track === "nightly" ? `${line} · Nightly track` : line;
  const code = [health.branch, health.commit].filter((part) => part !== undefined).join(" at ");
  return code === "" ? `${line} · Preview` : `${line} · Preview of ${code}`;
}

// The newer server version the owner can update to, if there is one. A preview server runs a branch on purpose, so
// it is never told to update.
export function serverUpdate(health: Health): string | undefined {
  if (health.preview === true || health.latestVersion === undefined) return undefined;
  return compareVersions(health.latestVersion, health.version) > 0 ? health.latestVersion : undefined;
}

// How to update the connected server: a preview server moves to the newest preview build, and any other server to the
// newest version on its track. With no health yet, it gives the stable command.
export function serverUpdateSteps(health: Health | undefined): ServerUpdateSteps {
  return { release: health === undefined ? undefined : newerRelease(health), text: "Run this on the server to update:", command: installCommand(health) };
}

// The installed version next to the newer release, if there is one.
function newerRelease(health: Health): ServerUpdateSteps["release"] {
  const latest = serverUpdate(health);
  return latest === undefined ? undefined : { title: "Update available", installed: serverVersionLine(health), latest: `New version: ${latest}` };
}

function installCommand(health: Health | undefined): string {
  const repository = installRepository(health?.repository);
  if (health?.preview === true) return `curl -fsSL ${installScript(repository, "preview")} | bash -s -- --preview`;
  if (health?.track === "nightly") return `curl -fsSL ${installScript(repository, TRACK_RELEASES.nightly)} | bash -s -- --nightly`;
  return `curl -fsSL ${installScript(repository, TRACK_RELEASES.stable)} | bash`;
}

// The repo to install from: the one the server came from, so a fork's server stays on the fork. The owner pastes the
// command into a shell, so a name that isn't a plain repo name is never used.
function installRepository(reported: string | undefined): string {
  return reported !== undefined && new RegExp(REPOSITORY_PATTERN).test(reported) ? reported : DEFAULT_REPOSITORY;
}

function installScript(repository: string, release: string): string {
  return `https://github.com/${repository}/releases/download/${release}/install.sh`;
}
