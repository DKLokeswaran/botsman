// Builds the server that the install script downloads, for the CPU type this runs on: the server as one JavaScript file,
// the built web dashboard, the sandbox helper, its own copy of Node, and the files the install needs. It holds no source
// code and needs nothing else on the machine it is installed on.
//   GITHUB_REPOSITORY=<owner/repo> node scripts/build-server.ts <folder to write to> [preview branch]
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { rolldown } from "rolldown";

const ROOT = path.join(import.meta.dirname, "..");
const PLATFORM = `linux-${process.arch}`;
const START_TIMEOUT_MS = 30_000;
// Each of these becomes one file in `out/` with everything it imports inside it.
const PROGRAMS = { server: "server/src/main.ts", backup: "server/src/backup-cli.ts", "reset-password": "server/src/reset-password-cli.ts" };
const COPIED: Record<string, string> = {
  "apps/web/dist": "dashboard",
  "deploy/botsman.service": "setup/botsman.service",
  "deploy/apparmor-bwrap": "setup/apparmor-bwrap",
  [`server/node_modules/@earendil-works/pi-env/bin/pi-env-${PLATFORM}/pi-env`]: "sandbox/pi-env",
};
const FONTS = "packages/tokens/fonts";

function text(file: string): string {
  return readFileSync(path.join(ROOT, file), "utf8").trim();
}

// Packs each program into one file, and returns the source files that went in. Names are kept, because errors are told
// apart by their class name.
async function packPrograms(folder: string): Promise<Set<string>> {
  const sources = new Set<string>();
  for (const [name, input] of Object.entries(PROGRAMS)) {
    const build = await rolldown({ input: path.join(ROOT, input), platform: "node" });
    const { output } = await build.write({ file: path.join(folder, "out", `${name}.js`), format: "esm", codeSplitting: false, minify: true, keepNames: true });
    for (const file of output) if (file.type === "chunk") for (const source of Object.keys(file.modules)) sources.add(source);
  }
  return sources;
}

// The folder of the npm package a source file belongs to, or undefined for the repo's own code.
function packageFolder(source: string): string | undefined {
  return /^(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(source)?.[1];
}

// The licences of Node, the dashboard's fonts, and every package inside the packed programs, which must travel with the copies.
async function licences(sources: Set<string>): Promise<string> {
  const response = await fetch(`https://raw.githubusercontent.com/nodejs/node/${process.version}/LICENSE`);
  if (!response.ok) throw new Error(`Couldn't read Node's licence: ${response.status}`);
  const entries = new Map([[`Node.js ${process.version}`, await response.text()]]);
  for (const file of readdirSync(path.join(ROOT, FONTS)).filter((name) => name.endsWith("-OFL.txt"))) entries.set(`${file.replace("-OFL.txt", "")} font`, text(path.join(FONTS, file)));
  for (const folder of new Set([...sources].flatMap((source) => packageFolder(source) ?? []))) {
    const { name, version, license } = JSON.parse(readFileSync(path.join(folder, "package.json"), "utf8")) as { name: string; version: string; license?: string };
    const file = readdirSync(folder, { withFileTypes: true }).find((entry) => entry.isFile() && /^licen[cs]e/i.test(entry.name))?.name;
    entries.set(`${name} ${version}`, file === undefined ? `Licence: ${license ?? "not stated"}` : readFileSync(path.join(folder, file), "utf8"));
  }
  return [...entries].sort(([a], [b]) => a.localeCompare(b)).map(([title, body]) => `${title}\n\n${body.trim()}\n`).join(`\n${"-".repeat(80)}\n\n`);
}

function product(branch: string | undefined): object {
  const commit = execFileSync("git", ["rev-parse", "--short=7", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
  return { version: JSON.parse(text("server/package.json")).version, repository: process.env.GITHUB_REPOSITORY, commit, branch };
}

// Fills `folder` with the program folder as it is installed.
async function fillProgram(folder: string, branch: string | undefined): Promise<void> {
  execFileSync("pnpm", ["--filter", "@botsman/web", "build"], { cwd: ROOT, stdio: "inherit" });
  const sources = await packPrograms(folder);
  for (const [from, to] of Object.entries(COPIED)) cpSync(path.join(ROOT, from), path.join(folder, to), { recursive: true });
  cpSync(process.execPath, path.join(folder, "node"), { dereference: true });
  for (const program of ["node", "sandbox/pi-env"]) chmodSync(path.join(folder, program), 0o755);
  writeFileSync(path.join(folder, "product.json"), `${JSON.stringify(product(branch), null, 2)}\n`);
  writeFileSync(path.join(folder, "licenses.txt"), await licences(sources));
}

// Starts the built server on a free port with empty data, so a server with a missing file is never published.
async function checkStarts(folder: string, dataDir: string): Promise<void> {
  const env = { PATH: "/usr/bin:/bin", HOME: dataDir, BOTSMAN_PORT: "0", BOTSMAN_DATA_DIR: dataDir, BOTSMAN_PREVIEW: "1", BOTSMAN_SYNC_MODELS: "0" };
  const server = spawn(path.join(folder, "node"), ["out/server.js"], { cwd: folder, env, stdio: ["ignore", "pipe", "inherit"] });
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
  if (!output.includes("Botsman listening")) throw new Error("The built server didn't start");
}

async function main(): Promise<void> {
  const [target, branch] = process.argv.slice(2);
  if (target === undefined || !process.env.GITHUB_REPOSITORY) throw new Error("Usage: GITHUB_REPOSITORY=<owner/repo> node scripts/build-server.ts <folder to write to> [preview branch]");
  // The server ships with the Node that builds it.
  if (process.version !== `v${text(".node-version")}`) throw new Error(`Build the server with Node ${text(".node-version")}; this is ${process.version}`);
  const work = mkdtempSync(path.join(tmpdir(), "botsman-build-"));
  try {
    const folder = path.join(work, "botsman");
    mkdirSync(folder);
    await fillProgram(folder, branch);
    await checkStarts(folder, path.join(work, "data"));
    mkdirSync(target, { recursive: true });
    execFileSync("tar", ["-czf", path.resolve(target, `botsman-server-${PLATFORM}.tar.gz`), "-C", work, "botsman"], { stdio: "inherit" });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

await main();
