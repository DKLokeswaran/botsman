// Release helpers for the workflows.
//   node scripts/release.ts check <android|windows|server> <tag>
//   node scripts/release.ts preview <android|windows>
//   node scripts/release.ts nightly-check <android|windows|server>...
//   node scripts/release.ts nightly <android|windows|server>
//   node scripts/release.ts manifest <android|windows|server> <release> <file> [signature file or more builds]
//   node scripts/release.ts publish <android|windows|server> <tag|preview|nightly> <file> [signature file or more builds]
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PREVIEW_APP_NAME } from "../packages/client-core/src/app-name.ts";
import { isNightlyVersion, TRACK_RELEASES } from "../packages/protocol/src/release-track.ts";
import { compareVersions, PROTOCOL_VERSION } from "../packages/protocol/src/version.ts";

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
// The workflow that runs the type checks and tests on every push to `main`.
const CHECKS_WORKFLOW = "ci.yml";

function readConfig(part: Part): Config {
  return JSON.parse(readFileSync(path.join(ROOT, VERSION_FILES[part]), "utf8")) as Config;
}

function writeConfig(part: Part, config: Config): void {
  writeFileSync(path.join(ROOT, VERSION_FILES[part]), `${JSON.stringify(config, null, 2)}\n`);
}

// The part of a config file that holds the version.
function versionHolder(part: Part, config: Config): Config {
  return part === "android" ? config.expo : config;
}

// The version a part's own config file states.
function fileVersion(part: Part): string {
  return versionHolder(part, readConfig(part)).version;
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
// It is also refused when it lacks a commit that nightly users already have.
function check(part: Part, tag: string): void {
  const [wanted, found] = [tagVersion(part, tag), fileVersion(part)];
  if (wanted !== found) throw new Error(`Tag ${tag} says ${wanted}, but ${VERSION_FILES[part]} says ${found}. Set the version in the file, commit, and tag that commit.`);
  if (part === "android") checkVersionCode(wanted);
  checkIncludesNightly(part, tag);
}

function checkVersionCode(version: string): void {
  const [wanted, found] = [versionCode(version), readConfig("android").expo.android.versionCode];
  if (wanted !== found) throw new Error(`Version ${version} needs versionCode ${wanted} in ${VERSION_FILES.android}, which says ${found}.`);
}

// Runs git and returns what it prints.
function git(...args: string[]): string {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();
}

// The newest tag that starts with the prefix, such as `nightly-android-v`, or undefined with none. With `before`, it is
// the newest one older than that version.
function newestTag(prefix: string, before?: string): string | undefined {
  const versions = git("tag", "--list", `${prefix}*`).split("\n").filter((tag) => tag !== "").map((tag) => tag.slice(prefix.length));
  const wanted = before === undefined ? versions : versions.filter((version) => compareVersions(version, before) < 0);
  const newest = wanted.sort(compareVersions).at(-1);
  return newest === undefined ? undefined : `${prefix}${newest}`;
}

function isInThisCommit(tag: string): boolean {
  try {
    execFileSync("git", ["merge-base", "--is-ancestor", tag, "HEAD"], { cwd: ROOT, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

// Nightly users move to the next stable release, so it must hold everything in the part's newest nightly.
function checkIncludesNightly(part: Part, tag: string): void {
  const nightly = newestTag(`nightly-${part}-v`);
  if (nightly !== undefined && !isInThisCommit(nightly)) throw new Error(`Tag ${tag} is on a commit that lacks changes already in ${nightly}. Tag a commit that includes them.`);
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

// A nightly's version, such as 0.3.1-nightly.20261222.57+abc1234. It is newer than the stable release in the config
// file and older than the next one. The date and the run number put nightlies in order, and the commit names the code.
export function nightlyVersion(stableVersion: string, date: string, runNumber: string, commit: string): string {
  const [major, minor, patch] = stableVersion.split(".").map(Number) as [number, number, number];
  const version = `${major}.${minor}.${patch + 1}-nightly.${date}.${runNumber}+${commit.slice(0, 7)}`;
  if (!isNightlyVersion(version)) throw new Error(`"${version}" is not a nightly version`);
  return version;
}

// Writes the nightly version into this checkout's config file. The app stays the real app, with its stable feed and
// Android version code. The workflow runs this on the build machine only; nothing is committed.
function nightly(part: Part): string {
  const config = readConfig(part);
  const holder = versionHolder(part, config);
  holder.version = nightlyVersion(holder.version, requiredEnv("NIGHTLY_DATE"), requiredEnv("GITHUB_RUN_NUMBER"), requiredEnv("GITHUB_SHA"));
  writeConfig(part, config);
  return holder.version;
}

// The file that every stable release with release tracks holds.
const TRACKS_FILE = "packages/protocol/src/release-track.ts";

// Refuses a nightly that isn't from `main`, whose commit hasn't passed its checks, or whose stable version isn't ready.
function checkNightly(parts: readonly Part[]): void {
  if (requiredEnv("GITHUB_REF") !== "refs/heads/main") throw new Error("Nightlies are built from main only. Pick main under \"Use workflow from\".");
  if (parts.length === 0) throw new Error("Tick at least one part to build.");
  for (const part of parts) checkStableIsOut(part);
  checkCommitPassed(requiredEnv("GITHUB_SHA"));
}

// Without this, nightlies made after a version is raised would be newer than the stable release of that version. A tag
// isn't enough: a stable release that publishes later would replace a newer nightly in the feed. A stable server from
// before release tracks has an install script that would put it back over a nightly.
function checkStableIsOut(part: Part): void {
  const tag = `${part}-v${fileVersion(part)}`;
  if (!hasRelease(tag)) throw new Error(`${TITLES[part]} ${fileVersion(part)} isn't released yet. Release ${tag} as stable first, then build nightlies.`);
  if (git("ls-tree", "--name-only", tag, TRACKS_FILE) === "") throw new Error(`${tag} came before release tracks. Release a newer stable version first, then build nightlies.`);
}

function checkCommitPassed(commit: string): void {
  const args = ["run", "list", "--workflow", CHECKS_WORKFLOW, "--commit", commit, "--branch", "main", "--event", "push", "--limit", "1", "--json", "status,conclusion"];
  const [run] = JSON.parse(execFileSync("gh", args, { encoding: "utf8" })) as { status: string; conclusion: string }[];
  if (run === undefined) throw new Error(`No checks ran on ${commit}, so it can't become a nightly.`);
  if (run.status !== "completed") throw new Error(`The checks on ${commit} haven't finished. Start the nightly again when they have.`);
  if (run.conclusion !== "success") throw new Error(`The checks on ${commit} ended with "${run.conclusion}", so it can't become a nightly.`);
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

// The releases that hold the newest files of a feed, with how each is made the first time.
const FEEDS: Record<string, string[]> = {
  [TRACK_RELEASES.stable]: ["--title", "Update manifests", "--notes", "The files installed apps and servers read to find newer builds, and the server's install script."],
  [TRACK_RELEASES.nightly]: ["--prerelease", "--title", "Nightly update manifests", "--notes", "The files apps and servers on the nightly track read to find newer builds, and the server's install script. Each nightly build has its own release."],
  [PREVIEW_RELEASE]: ["--prerelease", "--title", "Preview builds", "--notes", "Test builds from the preview workflow. Only the Botsman Preview apps and preview servers read these files."],
};

// Replaces files in a feed's release. Two builds may create the release at once, so a failed create still passes when
// the release now exists.
function updateFeed(feed: string, files: readonly string[]): void {
  if (!hasRelease(feed)) {
    try {
      gh("release", "create", feed, "--latest=false", ...FEEDS[feed]!);
    } catch (error) {
      if (!hasRelease(feed)) throw error;
    }
  }
  gh("release", "upload", feed, ...files, "--clobber");
}

// Publishes a tagged build as its own release, then replaces the part's files in both tracks' feeds, because nightly
// users get stable releases too. The notes start at the part's stable release before this one.
function publishRelease(part: Part, tag: string, files: readonly string[]): void {
  const title = `${TITLES[part]} ${tagVersion(part, tag)}`;
  gh("release", "create", tag, ...files, "--title", title, "--generate-notes", ...notesStart(part, tag), "--latest=false");
  const feed = feedFiles(part, tag, files);
  for (const release of Object.values(TRACK_RELEASES)) updateFeed(release, feed);
}

// Without a start, GitHub may begin a stable release's notes at a nightly, and leave out what came before it.
function notesStart(part: Part, tag: string): string[] {
  const previous = newestTag(`${part}-v`, tagVersion(part, tag));
  return previous === undefined ? [] : ["--notes-start-tag", previous];
}

// Publishes a nightly build as its own pre-release, then replaces the part's files in the nightly feed. The tag leaves
// out the commit, and starts with `nightly-` so it never starts a stable release.
function publishNightly(part: Part, files: readonly string[]): void {
  const version = fileVersion(part);
  if (!isNightlyVersion(version)) throw new Error(`${VERSION_FILES[part]} says ${version}, which is not a nightly version`);
  checkNoNewerStable(part, version);
  const [name, commit] = version.split("+") as [string, string];
  const tag = `nightly-${part}-v${name}`;
  gh("release", "create", tag, ...files, "--target", requiredEnv("GITHUB_SHA"), "--prerelease", "--latest=false", "--title", `${TITLES[part]} ${name}`, "--notes", `Nightly build of main at ${commit}.`);
  updateFeed(TRACK_RELEASES.nightly, feedFiles(part, tag, files));
}

// A stable release can come out while a nightly builds. The nightly must not replace it in the feed.
function checkNoNewerStable(part: Part, version: string): void {
  git("fetch", "--tags", "--quiet");
  const stable = newestTag(`${part}-v`);
  if (stable !== undefined && compareVersions(stable.slice(`${part}-v`.length), version) > 0) throw new Error(`${stable} came out while this nightly was building, so the nightly isn't published.`);
}

// Replaces the part's build and its feed files in the `preview` release, which preview apps and servers read.
function publishPreview(part: Part, files: readonly string[]): void {
  updateFeed(PREVIEW_RELEASE, [...files, ...feedFiles(part, PREVIEW_RELEASE, files)]);
}

function publish(part: Part, release: string, files: readonly string[]): void {
  if (release === PREVIEW_RELEASE) publishPreview(part, files);
  else if (release === TRACK_RELEASES.nightly) publishNightly(part, files);
  else publishRelease(part, release, files);
}

const USAGE =
  "Usage: release.ts check <android|windows|server> <tag> | preview <android|windows> | nightly-check <android|windows|server>... | nightly <android|windows|server> | manifest <android|windows|server> <release> <file> [signature file or more builds] | publish <android|windows|server> <tag|preview|nightly> <file> [signature file or more builds]";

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
  if (command === "nightly-check") return checkNightly(process.argv.slice(3).map(parsePart));
  const part = parsePart(partName);
  if (command === "check") return check(part, requiredArgument(name));
  if (command === "preview") return void console.log(preview(asApp(part)));
  if (command === "nightly") return void console.log(nightly(part));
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
