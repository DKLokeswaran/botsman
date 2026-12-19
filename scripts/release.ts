// Release helpers for the workflows.
//   node scripts/release.ts check <android|windows|server> <tag>
//   node scripts/release.ts preview <android|windows>
//   node scripts/release.ts manifest <android|windows|server> <release> <file> [signature file or more builds]
//   node scripts/release.ts publish <android|windows|server> <tag|preview> <file> [signature file or more builds]
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PREVIEW_APP_NAME } from "../packages/client-core/src/app-name.ts";
import { PROTOCOL_VERSION } from "../packages/protocol/src/version.ts";

type Part = "android" | "windows" | "server";
type App = Exclude<Part, "server">;
type Config = Record<string, any>;

const ROOT = path.join(import.meta.dirname, "..");
const VERSION_FILES: Record<Part, string> = {
  android: "apps/android/app.json",
  windows: "apps/windows/src-tauri/tauri.conf.json",
  server: "server/package.json",
};
const TITLES: Record<Part, string> = { android: "Android", windows: "Windows", server: "Server" };
const PREVIEW_RELEASE = "preview";
const UPDATES_RELEASE = "updates";

function readConfig(part: Part): Config {
  return JSON.parse(readFileSync(path.join(ROOT, VERSION_FILES[part]), "utf8")) as Config;
}

function writeConfig(part: Part, config: Config): void {
  writeFileSync(path.join(ROOT, VERSION_FILES[part]), `${JSON.stringify(config, null, 2)}\n`);
}

// The version a part's own config file states.
function fileVersion(part: Part): string {
  const config = readConfig(part);
  return part === "android" ? config.expo.version : config.version;
}

// The version a tag such as `android-v0.2.0` names.
function tagVersion(part: Part, tag: string): string {
  const prefix = `${part}-v`;
  if (!tag.startsWith(prefix) || !/^\d+\.\d+\.\d+$/.test(tag.slice(prefix.length))) throw new Error(`"${tag}" is not a ${prefix}<major>.<minor>.<patch> tag`);
  return tag.slice(prefix.length);
}

// Android wants a whole number that grows with every release: 1.2.3 becomes 10203.
export function versionCode(version: string): number {
  const [major, minor, patch] = version.split(".").map(Number) as [number, number, number];
  return major * 10_000 + minor * 100 + patch;
}

// A release is refused when its tag and the part's config file disagree, so an installed copy always knows its version.
function check(part: Part, tag: string): void {
  const [wanted, found] = [tagVersion(part, tag), fileVersion(part)];
  if (wanted !== found) throw new Error(`Tag ${tag} says ${wanted}, but ${VERSION_FILES[part]} says ${found}. Set the version in the file, commit, and tag that commit.`);
  if (part === "android") checkVersionCode(wanted);
}

function checkVersionCode(version: string): void {
  const [wanted, found] = [versionCode(version), readConfig("android").expo.android.versionCode];
  if (wanted !== found) throw new Error(`Version ${version} needs versionCode ${wanted} in ${VERSION_FILES.android}, which says ${found}.`);
}

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

// A preview's version, such as 0.0.42-preview+0.2.0.abc1234. The workflow's run number, which grows with every run,
// leads, so a newer preview is always the newer version, whatever the branch's own version. After the `+`, which semver
// ignores when it orders versions, come the config file's version and the commit, to name the code.
export function previewVersion(baseVersion: string, runNumber: string, commit: string): string {
  return `0.0.${runNumber}-preview+${baseVersion}.${commit.slice(0, 7)}`;
}

// Where a repo's preview apps find their newest build, so a fork's previews read the fork's own `preview` release.
function previewManifestUrl(app: App): string {
  return `https://github.com/${requiredEnv("GITHUB_REPOSITORY")}/releases/download/${PREVIEW_RELEASE}/${app}.json`;
}

// Turns this checkout's app config into the preview app's: its own app id and name, a preview version, and the
// preview update feed. The workflow runs this on the build machine only; nothing is committed.
function preview(app: App): string {
  const runNumber = requiredEnv("GITHUB_RUN_NUMBER");
  const version = previewVersion(fileVersion(app), runNumber, requiredEnv("GITHUB_SHA"));
  const config = readConfig(app);
  if (app === "android") previewAndroid(config, version, Number(runNumber));
  else previewWindows(config, version);
  writeConfig(app, config);
  return version;
}

// The preview app's version code is the run number, which only has to grow among preview builds.
function previewAndroid(config: Config, version: string, runNumber: number): void {
  const expo = config.expo;
  expo.name = PREVIEW_APP_NAME;
  expo.version = version;
  expo.android.package = `${expo.android.package}.preview`;
  expo.android.versionCode = runNumber;
  expo.extra.updateManifestUrl = previewManifestUrl("android");
}

function previewWindows(config: Config, version: string): void {
  config.productName = PREVIEW_APP_NAME;
  config.version = version;
  config.identifier = `${config.identifier}.preview`;
  config.app.windows[0].title = PREVIEW_APP_NAME;
  config.plugins.updater.endpoints = [previewManifestUrl("windows")];
  // Its own link scheme, so a click on a preview's notification never opens the real app.
  config.plugins["deep-link"].desktop.schemes = ["botsman-preview"];
}

function downloadUrl(release: string, file: string): string {
  return `https://github.com/${requiredEnv("GITHUB_REPOSITORY")}/releases/download/${release}/${path.basename(file)}`;
}

// What an installed app, a server, or the server's install script reads to learn about a newer build, with the version
// in the part's config file. The Windows file has the shape Tauri's updater expects. `files` is the build, followed by
// its signature for Windows, or one build for each CPU type for the server.
function manifest(part: Part, release: string, files: readonly string[]): unknown {
  const shared = { version: fileVersion(part), protocol: PROTOCOL_VERSION, pub_date: new Date().toISOString() };
  if (part === "server") return { ...shared, platforms: Object.fromEntries(files.map((file) => [serverPlatform(file), download(release, file)])) };
  const [build, signatureFile] = files as [string, string?];
  if (part === "android") return { ...shared, versionCode: readConfig("android").expo.android.versionCode, ...download(release, build) };
  if (signatureFile === undefined) throw new Error("The Windows manifest needs the installer's .sig file");
  const signature = readFileSync(signatureFile, "utf8").trim();
  return { ...shared, platforms: { "windows-x86_64": { url: downloadUrl(release, build), signature } } };
}

// A published file's address and digest.
function download(release: string, file: string): { url: string; sha256: string } {
  return { url: downloadUrl(release, file), sha256: createHash("sha256").update(readFileSync(file)).digest("hex") };
}

// The CPU type in a server build's name, such as `linux-x64` in `botsman-server-linux-x64.tar.gz`.
function serverPlatform(file: string): string {
  const platform = /^botsman-server-(linux-\w+)\.tar\.gz$/.exec(path.basename(file))?.[1];
  if (platform === undefined) throw new Error(`"${file}" is not a server build`);
  return platform;
}

// Runs the GitHub CLI, its output shown in the workflow's log.
function gh(...args: string[]): void {
  execFileSync("gh", args, { stdio: "inherit" });
}

// True when the repo has the release, without printing anything.
function hasRelease(release: string): boolean {
  try {
    execFileSync("gh", ["release", "view", release], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

// The files that tell installed copies about the build: the part's update manifest, `<part>.json`, and for the server
// also the install script. Both are written to the runner's temporary folder.
function feedFiles(part: Part, release: string, files: readonly string[]): string[] {
  const manifestFile = writeManifest(part, release, files);
  return part === "server" ? [writeInstallScript(), manifestFile] : [manifestFile];
}

// The server's install script, set to install from the repo that publishes it.
function writeInstallScript(): string {
  const source = readFileSync(path.join(ROOT, "deploy/install.sh"), "utf8");
  const script = source.replaceAll("DKLokeswaran/botsman", requiredEnv("GITHUB_REPOSITORY"));
  const file = path.join(requiredEnv("RUNNER_TEMP"), "install.sh");
  writeFileSync(file, script);
  return file;
}

function writeManifest(part: Part, release: string, files: readonly string[]): string {
  const manifestFile = path.join(requiredEnv("RUNNER_TEMP"), `${part}.json`);
  writeFileSync(manifestFile, `${JSON.stringify(manifest(part, release, files), null, 2)}\n`);
  return manifestFile;
}

// Publishes a tagged build as its own release, then replaces the part's files in the `updates` release, which
// installed copies read to find this build.
function publishRelease(part: Part, tag: string, files: readonly string[]): void {
  const title = `${TITLES[part]} ${tagVersion(part, tag)}`;
  gh("release", "create", tag, ...files, "--title", title, "--generate-notes", "--latest=false");
  const feed = feedFiles(part, tag, files);
  if (!hasRelease(UPDATES_RELEASE)) {
    gh("release", "create", UPDATES_RELEASE, "--title", "Update manifests", "--notes", "The files installed apps and servers read to find newer builds, and the server's install script.", "--latest=false");
  }
  gh("release", "upload", UPDATES_RELEASE, ...feed, "--clobber");
}

// Replaces the part's build and its feed files in the `preview` release, which preview apps and servers read. Two builds
// may create the release at once, so a failed create still passes when the release now exists.
function publishPreview(part: Part, files: readonly string[]): void {
  const feed = feedFiles(part, PREVIEW_RELEASE, files);
  if (!hasRelease(PREVIEW_RELEASE)) {
    try {
      gh("release", "create", PREVIEW_RELEASE, "--prerelease", "--latest=false", "--title", "Preview builds", "--notes", "Test builds from the preview workflow. Only the Botsman Preview apps and preview servers read these files.");
    } catch (error) {
      if (!hasRelease(PREVIEW_RELEASE)) throw error;
    }
  }
  gh("release", "upload", PREVIEW_RELEASE, ...files, ...feed, "--clobber");
}

function publish(part: Part, release: string, files: readonly string[]): void {
  if (release === PREVIEW_RELEASE) publishPreview(part, files);
  else publishRelease(part, release, files);
}

const USAGE =
  "Usage: release.ts check <android|windows|server> <tag> | preview <android|windows> | manifest <android|windows|server> <release> <file> [signature file or more builds] | publish <android|windows|server> <tag|preview> <file> [signature file or more builds]";

function parsePart(value: string | undefined): Part {
  if (value === "android" || value === "windows" || value === "server") return value;
  throw new Error("Name the part: android, windows, or server");
}

// Only the apps have a config to turn into a preview's. A server build names its branch in product.json.
function asApp(part: Part): App {
  if (part === "server") throw new Error(USAGE);
  return part;
}

function requiredArgument(value: string | undefined): string {
  if (value === undefined) throw new Error(USAGE);
  return value;
}

function main(): void {
  const [command, partName, name, ...files] = process.argv.slice(2);
  const part = parsePart(partName);
  if (command === "check") return check(part, requiredArgument(name));
  if (command === "preview") return void console.log(preview(asApp(part)));
  if (files.length === 0) throw new Error(USAGE);
  if (command === "manifest") return void console.log(JSON.stringify(manifest(part, requiredArgument(name), files), null, 2));
  if (command === "publish") return publish(part, requiredArgument(name), files);
  throw new Error(USAGE);
}

if (import.meta.main) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
