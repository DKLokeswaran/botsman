import { compareVersions, type Health, REPOSITORY_PATTERN } from "@botsman/protocol";

// Where the install command points when the server's repo isn't known.
const DEFAULT_REPOSITORY = "DKLokeswaran/botsman";

// What the apps tell the owner to run on the server. The apps can't update a server themselves.
export type ServerUpdateSteps = { text: string; command: string };

// The connected server's version as settings shows it, such as "Server 0.2.0" or, for a preview server,
// "Server 0.2.0 · Preview of fix-login at abc1234".
export function serverVersionLine(health: Health): string {
  const line = `Server ${health.version}`;
  if (health.preview !== true) return line;
  const code = [health.branch, health.commit].filter((part) => part !== undefined).join(" at ");
  return code === "" ? `${line} · Preview` : `${line} · Preview of ${code}`;
}

// The newer server release the owner can update to, if there is one. A preview server runs a branch on purpose, so
// it is never told to update.
export function serverUpdate(health: Health): string | undefined {
  if (health.preview === true || health.latestVersion === undefined) return undefined;
  return compareVersions(health.latestVersion, health.version) > 0 ? health.latestVersion : undefined;
}

// How to update the connected server: a preview server moves to the newest preview build, and any other server to its
// newest release. A server that names no repo runs from a clone, whose own script knows the repo, so a fork's server
// stays on the fork. With no health yet, it gives the release command.
export function serverUpdateSteps(health: Health | undefined): ServerUpdateSteps {
  const repository = installRepository(health?.repository);
  if (health?.preview === true) {
    return { text: "To update this preview server, run this on the server:", command: `curl -fsSL ${installScript(repository, "preview")} | bash -s -- --preview` };
  }
  const latest = health === undefined ? undefined : serverUpdate(health);
  const lead = latest === undefined ? "" : `Server ${latest} is available. `;
  if (health !== undefined && health.repository === undefined) return { text: `${lead}To update, run this in the Botsman folder on the server:`, command: "deploy/install.sh" };
  return { text: `${lead}To update, run this on the server:`, command: `curl -fsSL ${installScript(repository, "updates")} | bash` };
}

// The repo to install from: the one the server came from, so a fork's server stays on the fork. The owner pastes the
// command into a shell, so a name that isn't a plain repo name is never used.
function installRepository(reported: string | undefined): string {
  return reported !== undefined && new RegExp(REPOSITORY_PATTERN).test(reported) ? reported : DEFAULT_REPOSITORY;
}

function installScript(repository: string, release: "updates" | "preview"): string {
  return `https://github.com/${repository}/releases/download/${release}/install.sh`;
}
