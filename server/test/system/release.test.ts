import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { tempRoot } from "../helpers.ts";

const REPO = path.join(import.meta.dirname, "..", "..", "..");
const PARTS = ["android", "windows", "server"] as const;
const RUN = { GITHUB_REPOSITORY: "owner/botsman", GITHUB_REF: "refs/heads/main", GITHUB_RUN_NUMBER: "57", NIGHTLY_DATE: "20261222" };

// Runs the real release script in a small git repo of its own. `gh` is a stand-in that logs each call and keeps a copy
// of the uploaded manifests, so nothing is published.
describe("release script", () => {
  let root: ReturnType<typeof tempRoot>;
  let repo: string;

  const inRoot = (...parts: string[]) => path.join(root.root, ...parts);
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=Owner", "-c", "user.email=owner@example.com", ...args], { cwd: repo, encoding: "utf8" }).trim();
  const ghCalls = () => (existsSync(inRoot("gh.log")) ? readFileSync(inRoot("gh.log"), "utf8") : "");
  const uploaded = (feed: string, file: string) => JSON.parse(readFileSync(inRoot("feeds", feed, file), "utf8")) as Record<string, unknown>;

  function commit(message: string): void {
    git("add", "-A");
    git("commit", "-q", "--allow-empty", "-m", message);
  }

  function setVersion(version: string): void {
    const [major, minor, patch] = version.split(".").map(Number) as [number, number, number];
    const configs = {
      "apps/android/app.json": { expo: { version, android: { versionCode: major * 10_000 + minor * 100 + patch } } },
      "apps/windows/src-tauri/tauri.conf.json": { version },
      "server/package.json": { name: "server", version },
    };
    for (const [file, config] of Object.entries(configs)) {
      mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
      writeFileSync(path.join(repo, file), JSON.stringify(config));
    }
  }

  // Answers the question about the commit's checks, and says that every release exists but the ones in unpublished.txt.
  function standInGh(checks: object[]): void {
    writeFileSync(
      inRoot("bin", "gh"),
      `#!/bin/bash
echo "$*" >> "${inRoot("gh.log")}"
case "$1 $2" in
  "run list") echo '${JSON.stringify(checks)}' ;;
  "release view") ! grep -qxF "$3" "${inRoot("unpublished.txt")}" ;;
  "release upload") mkdir -p "${inRoot("feeds")}/$3"; for file in "\${@:4}"; do [ -f "$file" ] && cp "$file" "${inRoot("feeds")}/$3/"; done; exit 0 ;;
esac
`,
    );
    chmodSync(inRoot("bin", "gh"), 0o755);
  }

  function release(args: string[], env: Record<string, string> = {}): { ok: boolean; output: string } {
    const result = spawnSync(process.execPath, ["scripts/release.ts", ...args], {
      cwd: repo,
      encoding: "utf8",
      env: { PATH: `${inRoot("bin")}:${process.env.PATH}`, HOME: root.home, RUNNER_TEMP: inRoot("out"), GITHUB_SHA: git("rev-parse", "HEAD"), ...RUN, ...env },
    });
    return { ok: result.status === 0, output: result.stdout + result.stderr };
  }

  function buildFile(name: string): string {
    writeFileSync(inRoot("out", name), "a build");
    return inRoot("out", name);
  }

  // A repo whose 0.3.0 is out as stable for every part, with one more commit on `main` whose checks passed.
  beforeEach(() => {
    root = tempRoot();
    repo = inRoot("repo");
    for (const folder of ["bin", "out", "repo/scripts", "repo/packages/protocol", "repo/packages/client-core/src", "repo/deploy"]) mkdirSync(inRoot(folder), { recursive: true });
    for (const file of ["scripts/release.ts", "packages/protocol/src", "packages/protocol/package.json", "packages/client-core/src/app-name.ts", "deploy/install.sh"]) cpSync(path.join(REPO, file), path.join(repo, file), { recursive: true });
    symlinkSync(path.join(REPO, "packages/protocol/node_modules"), path.join(repo, "packages/protocol/node_modules"));
    execFileSync("git", ["init", "-q", "--bare", inRoot("origin.git")]);
    git("init", "-q", "-b", "main");
    git("remote", "add", "origin", inRoot("origin.git"));
    setVersion("0.3.0");
    commit("Release 0.3.0");
    for (const part of PARTS) git("tag", `${part}-v0.3.0`);
    commit("Add search");
    writeFileSync(inRoot("unpublished.txt"), "");
    standInGh([{ status: "completed", conclusion: "success" }]);
  });

  afterEach(() => root.cleanup());

  it("accepts a nightly of main once its checks passed and every part's version is out", () => {
    expect(release(["nightly-check", ...PARTS])).toMatchObject({ ok: true });
    expect(ghCalls()).toContain(`--commit ${git("rev-parse", "HEAD")}`);
  });

  it("refuses a nightly from another branch, or with no part ticked", () => {
    expect(release(["nightly-check", "android"], { GITHUB_REF: "refs/heads/fix" }).output).toContain("built from main only");
    expect(release(["nightly-check"])).toMatchObject({ ok: false, output: expect.stringContaining("Tick at least one part") });
  });

  it.each([
    ["never ran", [], "No checks ran"],
    ["are still running", [{ status: "in_progress", conclusion: "" }], "haven't finished"],
    ["failed", [{ status: "completed", conclusion: "failure" }], 'ended with "failure"'],
  ])("refuses a nightly of a commit whose checks %s", (_, checks, reason) => {
    standInGh(checks);
    expect(release(["nightly-check", "server"])).toMatchObject({ ok: false, output: expect.stringContaining(reason) });
  });

  it("refuses a nightly after a version is raised, until that version is out as stable", () => {
    setVersion("0.4.0");
    commit("Raise the version");
    writeFileSync(inRoot("unpublished.txt"), "windows-v0.4.0\n");
    expect(release(["nightly-check", "windows"])).toMatchObject({ ok: false, output: expect.stringContaining("Release windows-v0.4.0 as stable first") });
    // The tag alone isn't enough, because its release may still be building.
    git("tag", "windows-v0.4.0");
    expect(release(["nightly-check", "windows"])).toMatchObject({ ok: false, output: expect.stringContaining("Release windows-v0.4.0 as stable first") });
    writeFileSync(inRoot("unpublished.txt"), "");
    expect(release(["nightly-check", "windows"])).toMatchObject({ ok: true });
  });

  it("refuses a nightly while the part's stable release is from before release tracks", () => {
    git("rm", "-q", "--cached", "packages/protocol/src/release-track.ts");
    git("commit", "-q", "-m", "A release without tracks");
    git("tag", "-f", "server-v0.3.0");
    commit("Add release tracks");
    expect(release(["nightly-check", "server"])).toMatchObject({ ok: false, output: expect.stringContaining("server-v0.3.0 came before release tracks") });
    expect(release(["nightly-check", "android"])).toMatchObject({ ok: true });
  });

  it("publishes a nightly as its own pre-release and changes only the nightly feed", () => {
    const version = `0.3.1-nightly.20261222.57+${git("rev-parse", "HEAD").slice(0, 7)}`;
    expect(release(["nightly", "android"]).output.trim()).toBe(version);
    expect(release(["publish", "android", "nightly", buildFile("botsman.apk")])).toMatchObject({ ok: true });
    const tag = "nightly-android-v0.3.1-nightly.20261222.57";
    expect(ghCalls()).toMatch(new RegExp(`release create ${tag} .*--target ${git("rev-parse", "HEAD")} --prerelease`));
    // The version code stays the stable release's.
    expect(uploaded("nightly", "android.json")).toMatchObject({ version, versionCode: 300, url: `https://github.com/owner/botsman/releases/download/${tag}/botsman.apk` });
    expect(existsSync(inRoot("feeds", "updates"))).toBe(false);
  });

  it("refuses to publish a build without a nightly version, or one that a stable release overtook", () => {
    const build = buildFile("botsman-server-linux-x64.tar.gz");
    expect(release(["publish", "server", "nightly", build]).output).toContain("not a nightly version");
    release(["nightly", "server"]);
    git("tag", "server-v0.3.1");
    git("push", "-q", "origin", "server-v0.3.1");
    git("tag", "-d", "server-v0.3.1");
    expect(release(["publish", "server", "nightly", build]).output).toContain("server-v0.3.1 came out while this nightly was building");
    expect(ghCalls()).not.toContain("release create");
  });

  it("publishes a stable release to both feeds, with notes from the stable release before it", () => {
    git("tag", "nightly-server-v0.3.1-nightly.20261222.57");
    setVersion("0.3.1");
    commit("Release 0.3.1");
    git("tag", "server-v0.3.1");
    expect(release(["check", "server", "server-v0.3.1"])).toMatchObject({ ok: true });
    expect(release(["publish", "server", "server-v0.3.1", buildFile("botsman-server-linux-x64.tar.gz")])).toMatchObject({ ok: true });
    for (const feed of ["updates", "nightly"]) {
      expect(uploaded(feed, "server.json")).toMatchObject({ version: "0.3.1" });
      expect(existsSync(inRoot("feeds", feed, "install.sh"))).toBe(true);
    }
    expect(ghCalls()).toContain("--notes-start-tag server-v0.3.0");
  });

  it("refuses a stable release that lacks a commit its newest nightly has", () => {
    git("tag", "nightly-windows-v0.3.1-nightly.20261222.9");
    git("switch", "-q", "-c", "hotfix");
    setVersion("0.3.1");
    commit("Release 0.3.1");
    git("switch", "-q", "main");
    commit("Add folders");
    git("tag", "nightly-windows-v0.3.1-nightly.20261222.10");
    git("switch", "-q", "hotfix");
    expect(release(["check", "windows", "windows-v0.3.1"])).toMatchObject({ ok: false, output: expect.stringContaining("lacks changes already in nightly-windows-v0.3.1-nightly.20261222.10") });
    // Another part's nightly doesn't matter.
    expect(release(["check", "server", "server-v0.3.1"])).toMatchObject({ ok: true });
  });
});
