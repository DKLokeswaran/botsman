// Builds the server bundle that the install script downloads: the server, its production dependencies, the built web
// dashboard, and the files the install needs. Nothing in it has to be built on the server it runs on.
//   GITHUB_REPOSITORY=<owner/repo> node scripts/bundle-server.ts <file.tar.gz> [preview branch]
import { execFileSync, spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const ROOT = path.join(import.meta.dirname, "..");
// The bundle keeps the repo's layout, so the server finds its files in the same places as in a checkout.
const BUNDLED = [
  "package.json",
  "pnpm-workspace.yaml",
  "pnpm-lock.yaml",
  ".npmrc",
  "deploy/apparmor-bwrap",
  "deploy/botsman.service",
  "packages/protocol/package.json",
  "packages/protocol/src",
  "server/package.json",
  "server/src",
  "apps/web/dist",
];
const START_TIMEOUT_MS = 30_000;

function run(cwd: string, command: string, ...args: string[]): void {
  execFileSync(command, args, { cwd, stdio: "inherit" });
}

// Fills `folder` with everything the server needs to run.
function fillBundle(folder: string, repository: string, branch: string | undefined): void {
  run(ROOT, "pnpm", "--filter", "@botsman/web", "build");
  for (const entry of BUNDLED) cpSync(path.join(ROOT, entry), path.join(folder, entry), { recursive: true });
  run(folder, "pnpm", "install", "--prod", "--frozen-lockfile", "--filter", "@botsman/server...");
  const commit = execFileSync("git", ["rev-parse", "--short=7", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
  writeFileSync(path.join(folder, "build.json"), `${JSON.stringify({ repository, commit, branch }, null, 2)}\n`);
}

// Starts the bundled server on a free port with empty data, so a bundle with a missing file is never published.
async function checkStarts(folder: string, dataDir: string): Promise<void> {
  const env = { ...process.env, BOTSMAN_PORT: "0", BOTSMAN_DATA_DIR: dataDir, BOTSMAN_PREVIEW: "1" };
  const server = spawn(process.execPath, ["src/main.ts"], { cwd: path.join(folder, "server"), env, stdio: ["ignore", "pipe", "inherit"] });
  const exited = new Promise<void>((resolve) => server.once("exit", () => resolve()));
  const timeout = setTimeout(() => server.kill("SIGKILL"), START_TIMEOUT_MS);
  let output = "";
  for await (const chunk of server.stdout) {
    output += String(chunk);
    if (output.includes("Botsman listening")) break;
  }
  clearTimeout(timeout);
  server.kill("SIGTERM");
  await exited;
  if (!output.includes("Botsman listening")) throw new Error("The bundled server didn't start");
}

async function main(): Promise<void> {
  const [file, branch] = process.argv.slice(2);
  const repository = process.env.GITHUB_REPOSITORY;
  if (file === undefined || !repository) throw new Error("Usage: GITHUB_REPOSITORY=<owner/repo> node scripts/bundle-server.ts <file.tar.gz> [preview branch]");
  const work = mkdtempSync(path.join(tmpdir(), "botsman-bundle-"));
  try {
    const folder = path.join(work, "botsman");
    mkdirSync(folder);
    fillBundle(folder, repository, branch);
    await checkStarts(folder, path.join(work, "data"));
    run(ROOT, "tar", "-czf", path.resolve(file), "-C", work, "botsman");
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

await main();
