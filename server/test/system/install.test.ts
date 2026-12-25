import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, openDatabaseReadOnly } from "../../src/store/database.ts";
import { tempRoot } from "../helpers.ts";

const REPO = path.join(import.meta.dirname, "..", "..", "..");
const INSTALL_SCRIPT = path.join(REPO, "deploy", "install.sh");
const PLATFORM = `linux-${process.arch}`;
const BUILD_NAME = `botsman-server-${PLATFORM}.tar.gz`;

// A server manifest as publishing writes it, with another CPU type's build first.
function manifest(version: string, url: string, sha256: string): string {
  return JSON.stringify({ version, protocol: 1, platforms: { "linux-other": { url: "http://127.0.0.1/other", sha256: "1" }, [PLATFORM]: { url, sha256 } } }, null, 2);
}

// Runs the real install script against a temporary home and a local download server. `systemctl`, `loginctl`, and
// `bwrap` are stand-ins, so nothing on this machine changes.
describe("install script", () => {
  let root: ReturnType<typeof tempRoot>;
  let downloads: Server;
  let bin: string;

  const inHome = (...parts: string[]) => path.join(root.home, ...parts);
  const appFile = (name: string) => readFileSync(inHome(".local/lib/botsman", name), "utf8");
  const unitFile = (service: string) => inHome(".config/systemd/user", `${service}.service`);
  const serviceCalls = () => (existsSync(path.join(root.root, "systemctl.log")) ? readFileSync(path.join(root.root, "systemctl.log"), "utf8") : "");

  beforeEach(async () => {
    root = tempRoot();
    bin = path.join(root.root, "bin");
    mkdirSync(bin);
    standInSystemctl("");
    for (const name of ["loginctl", "bwrap"]) standIn(name, "exit 0");
    downloads = createServer((request, response) => {
      const file = path.join(root.root, "releases", request.url ?? "");
      if (!existsSync(file)) return void response.writeHead(404).end();
      response.end(readFileSync(file));
    });
    await new Promise<void>((resolve) => downloads.listen(0, "127.0.0.1", resolve));
  });

  afterEach(async () => {
    await new Promise((resolve) => downloads.close(resolve));
    root.cleanup();
  });

  function standIn(name: string, body: string): void {
    const file = path.join(bin, name);
    writeFileSync(file, `#!/bin/sh\n${body}\n`);
    chmodSync(file, 0o755);
  }

  // Logs every call that changes a service, answers `show` with the service's settings, and runs `onStop` on a stop.
  function standInSystemctl(settings: string, onStop = ":"): void {
    const log = path.join(root.root, "systemctl.log");
    standIn("systemctl", `case "$2" in show) echo '${settings}'; exit;; stop) ${onStop};; esac\necho "$*" >> "${log}"`);
  }

  const releasesUrl = () => `http://127.0.0.1:${(downloads.address() as AddressInfo).port}`;

  // Publishes a small build holding only what the script itself uses: Node, the unit file, and the backup command.
  function publish(channel: "updates" | "nightly" | "preview", version: string, sha256?: string): void {
    const build = path.join(root.root, "build", "botsman");
    rmSync(build, { recursive: true, force: true });
    for (const folder of ["setup", "out"]) mkdirSync(path.join(build, folder), { recursive: true });
    symlinkSync(process.execPath, path.join(build, "node"));
    writeFileSync(path.join(build, "version.txt"), version);
    writeFileSync(path.join(build, "product.json"), JSON.stringify({ version, repository: "owner/botsman" }, null, 2));
    writeFileSync(path.join(build, "setup", "botsman.service"), readFileSync(path.join(REPO, "deploy", "botsman.service")));
    writeFileSync(path.join(build, "out", "backup.js"), `await import(${JSON.stringify(path.join(REPO, "server", "src", "backup-cli.ts"))});\n`);
    const folder = path.join(root.root, "releases", channel);
    mkdirSync(folder, { recursive: true });
    const file = path.join(folder, BUILD_NAME);
    execFileSync("tar", ["-czf", file, "-C", path.dirname(build), "botsman"]);
    const digest = createHash("sha256").update(readFileSync(file)).digest("hex");
    writeFileSync(path.join(folder, "server.json"), manifest(version, `${releasesUrl()}/${channel}/${BUILD_NAME}`, sha256 ?? digest));
  }

  async function install(...args: string[]): Promise<string> {
    const env = { PATH: `${bin}:${process.env.PATH}`, HOME: root.home, USER: "owner", BOTSMAN_RELEASES_URL: releasesUrl() };
    return (await promisify(execFile)("bash", [INSTALL_SCRIPT, ...args], { env })).stdout;
  }

  // A server installed from a clone: its unit runs from the clone, and its data is in the usual folder.
  function installFromClone(): string {
    const clone = inHome("botsman");
    mkdirSync(path.join(clone, "server"), { recursive: true });
    writeFileSync(path.join(clone, "server", "main.ts"), "old");
    mkdirSync(path.dirname(unitFile("botsman")), { recursive: true });
    writeFileSync(unitFile("botsman"), `[Service]\nWorkingDirectory=${clone}/server\n`);
    writeData();
    return clone;
  }

  // Gives the installed server a database in the first format.
  function writeData(): void {
    mkdirSync(root.dataDir);
    const db = openDatabase(path.join(root.dataDir, "server.db"));
    db.exec("PRAGMA user_version = 1");
    db.close();
  }

  // The old server may still be running during the backup, so the backup must not upgrade its database.
  function schemaVersion(): unknown {
    const db = openDatabaseReadOnly(path.join(root.dataDir, "server.db"));
    const row = db.prepare("PRAGMA user_version").get() as { user_version: number };
    db.close();
    return row.user_version;
  }

  it("installs the newest release, then replaces it with a newer one", async () => {
    publish("updates", "0.3.0");
    await install();
    expect(appFile("version.txt")).toBe("0.3.0");
    expect(readFileSync(unitFile("botsman"), "utf8")).toContain(`ExecStart=${inHome(".local/lib/botsman")}/node out/server.js`);
    expect(readFileSync(unitFile("botsman"), "utf8")).not.toMatch(/@[A-Z_]+@/);
    writeFileSync(inHome(".local/lib/botsman/left-over"), "");

    publish("updates", "0.4.0");
    expect(await install()).not.toContain("cloned repo");
    expect(appFile("version.txt")).toBe("0.4.0");
    expect(readdirSync(inHome(".local/lib"))).toEqual(["botsman"]);
    expect(existsSync(inHome(".local/lib/botsman/left-over"))).toBe(false);
    expect(existsSync(inHome(".botsman-backups"))).toBe(false);
  });

  it("leaves the running server alone when the download is missing or damaged", async () => {
    publish("updates", "0.3.0");
    await install();
    const calls = serviceCalls();

    publish("updates", "0.4.0", "0".repeat(64));
    await expect(install()).rejects.toThrow("doesn't match its checksum");
    writeFileSync(path.join(root.root, "releases/updates/server.json"), manifest("0.4.0", `${releasesUrl()}/missing`, "0".repeat(64)));
    await expect(install()).rejects.toThrow("Couldn't download server 0.4.0");
    expect(appFile("version.txt")).toBe("0.3.0");
    expect(readdirSync(inHome(".local/lib"))).toEqual(["botsman"]);
    expect(serviceCalls()).toBe(calls);
  });

  it("moves a server off its clone with a backup, and keeps the clone, the data, and older backups", async () => {
    const clone = installFromClone();
    for (let day = 10; day < 20; day += 1) mkdirSync(inHome(".botsman-backups", `2026-01-${day}`), { recursive: true });
    publish("updates", "0.3.0");
    expect(await install()).toContain("no longer runs from the cloned repo");
    expect(readFileSync(unitFile("botsman"), "utf8")).toContain(`WorkingDirectory=${inHome(".local/lib/botsman")}\n`);
    expect(readFileSync(path.join(clone, "server", "main.ts"), "utf8")).toBe("old");
    expect(schemaVersion()).toBe(1);
    const backups = readdirSync(inHome(".botsman-backups")).sort();
    expect(backups).toHaveLength(11);
    expect(existsSync(inHome(".botsman-backups", backups.at(-1)!, "data", "server.db"))).toBe(true);
  });

  it("changes nothing when the backup fails", async () => {
    installFromClone();
    writeFileSync(path.join(root.dataDir, "server.db"), "not a database");
    const unit = readFileSync(unitFile("botsman"), "utf8");
    publish("updates", "0.3.0");
    await expect(install()).rejects.toThrow("The backup failed");
    expect(readFileSync(unitFile("botsman"), "utf8")).toBe(unit);
    expect(serviceCalls()).toBe("");
  });

  it("backs up the folders the owner set in a systemd override", async () => {
    installFromClone();
    const [data, backups] = [inHome("my data"), inHome("my backups")];
    renameSync(root.dataDir, data);
    standInSystemctl(`BOTSMAN_PORT=7600 "BOTSMAN_DATA_DIR=${data}" "BOTSMAN_BACKUP_DIR=${backups}"`);
    publish("updates", "0.3.0");
    await install();
    expect(existsSync(path.join(backups, readdirSync(backups)[0]!, "data", "server.db"))).toBe(true);
    expect(existsSync(inHome(".botsman-backups"))).toBe(false);
  });

  it("refuses to replace a clone that sits where the program goes", async () => {
    mkdirSync(inHome(".local/lib/botsman/.git"), { recursive: true });
    publish("updates", "0.3.0");
    await expect(install()).rejects.toThrow("is a git clone");
    expect(existsSync(inHome(".local/lib/botsman/.git"))).toBe(true);
    expect(serviceCalls()).toBe("");
  });

  it("finishes the swap when the terminal closes or the owner presses Ctrl-C halfway", async () => {
    publish("updates", "0.3.0");
    await install();
    standInSystemctl("", "kill -HUP $PPID; kill -INT $PPID");
    publish("updates", "0.4.0");
    await install();
    expect(appFile("version.txt")).toBe("0.4.0");
    expect(serviceCalls().trim().split("\n").at(-1)).toBe("--user restart botsman.service");
  });

  it("moves to nightly with a backup of its own, updates there, and goes on to the next stable release", async () => {
    publish("updates", "0.3.0");
    await install();
    writeData();
    const beforeNightly = inHome(".botsman-backups-before-nightly");
    publish("nightly", "0.3.1-nightly.20261222.9+abc1234");
    expect(await install("--nightly")).toContain("/nightly/install.sh | bash -s -- --nightly");
    expect(readFileSync(unitFile("botsman"), "utf8")).toContain("\nEnvironment=BOTSMAN_TRACK=nightly\n");
    const [backup] = readdirSync(beforeNightly);
    expect(existsSync(path.join(beforeNightly, backup!, "data", "server.db"))).toBe(true);
    expect(schemaVersion()).toBe(1);

    publish("nightly", "0.3.1-nightly.20261222.10+def5678");
    await install("--nightly");
    expect(appFile("version.txt")).toBe("0.3.1-nightly.20261222.10+def5678");
    expect(readdirSync(beforeNightly)).toEqual([backup]);

    publish("updates", "0.3.1");
    await install();
    expect(appFile("version.txt")).toBe("0.3.1");
    expect(readFileSync(unitFile("botsman"), "utf8")).toContain("\nEnvironment=BOTSMAN_TRACK=stable\n");
  });

  it("never replaces a server with an older version, on either track", async () => {
    publish("updates", "0.3.0");
    publish("nightly", "0.3.1-nightly.20261222.57+abc1234");
    await install("--nightly");
    const [unit, calls] = [readFileSync(unitFile("botsman"), "utf8"), serviceCalls()];
    await expect(install()).rejects.toThrow("can't go back to an older version");
    expect(appFile("version.txt")).toBe("0.3.1-nightly.20261222.57+abc1234");
    expect(readFileSync(unitFile("botsman"), "utf8")).toBe(unit);
    expect(serviceCalls()).toBe(calls);

    publish("updates", "0.4.0");
    await install();
    await expect(install("--nightly")).rejects.toThrow("can't go back to an older version");
    expect(appFile("version.txt")).toBe("0.4.0");
  });

  it("changes tracks when both offer the version that is installed", async () => {
    for (const channel of ["updates", "nightly"] as const) publish(channel, "0.4.0");
    await install();
    await install("--nightly");
    expect(readFileSync(unitFile("botsman"), "utf8")).toContain("\nEnvironment=BOTSMAN_TRACK=nightly\n");
    expect(existsSync(inHome(".botsman-backups-before-nightly"))).toBe(false);
  });

  it("installs a preview next to the real server, and refuses a branch name", async () => {
    publish("updates", "0.3.0");
    await install();
    const unit = readFileSync(unitFile("botsman"), "utf8");
    publish("preview", "0.2.0");
    await install("--preview");
    expect(appFile("version.txt")).toBe("0.3.0");
    expect(readFileSync(unitFile("botsman"), "utf8")).toBe(unit);
    const preview = readFileSync(unitFile("botsman-preview"), "utf8");
    for (const line of ["BOTSMAN_PREVIEW=1", "BOTSMAN_PORT=7601", `BOTSMAN_DATA_DIR=${inHome(".botsman-preview")}`]) expect(preview).toContain(line);
    publish("preview", "0.1.0");
    await install("--preview");
    await expect(install("--preview", "fix-login")).rejects.toThrow("takes no branch");
  });
});
