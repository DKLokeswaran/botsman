import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PASSWORD, setUpServer, startTestServer, type TestServer } from "../helpers.ts";

const COMMAND = path.join(import.meta.dirname, "..", "..", "src", "reset-password-cli.ts");
const NEW_PASSWORD = "a brand new password";
const CTRL_C = "\u0003";
const CTRL_Z = "\u001a";

type Run = { code: number | null; output: string };

// Collects a process's output, and types each answer once its prompt has appeared.
function converse(child: ChildProcess, answers: readonly string[]): Promise<Run> {
  let output = "";
  let answered = 0;
  const read = (chunk: Buffer) => {
    output += String(chunk);
    const prompts = output.match(/characters: |again: /g)?.length ?? 0;
    while (answered < Math.min(prompts, answers.length)) child.stdin!.write(answers[answered++]!);
  };
  child.stdout!.on("data", read);
  child.stderr!.on("data", read);
  return new Promise((resolve) => child.once("close", (code) => resolve({ code, output })));
}

// The process id of a process's only child, once it has one.
async function childOf(pid: number): Promise<number> {
  const children = () => readFileSync(`/proc/${pid}/task/${pid}/children`, "utf8").trim();
  await expect.poll(children, { interval: 2 }).not.toBe("");
  return Number(children());
}

describe("the reset password command", () => {
  let server: TestServer;

  beforeEach(async () => {
    server = await startTestServer();
  });

  afterEach(async () => {
    await server.botsman.stop();
    server.root.cleanup();
  });

  const env = (dataDir: string) => ({ PATH: process.env.PATH, HOME: server.root.home, BOTSMAN_DATA_DIR: dataDir });

  // Runs the command in a terminal, which `script` provides, from a shell. What the command leaves unread would go to that
  // shell, so it is printed.
  const startInTerminal = (dataDir: string) =>
    spawn("script", ["-qec", `"${process.execPath}" "${COMMAND}"; code=$?; timeout --foreground 0.3 cat; exit $code`, "/dev/null"], { env: env(dataDir) });
  const inTerminal = (answers: readonly string[], dataDir = server.root.dataDir) => converse(startInTerminal(dataDir), answers);

  it("resets the password while the server runs, asking again until it is allowed and typed twice", async () => {
    await setUpServer(server);
    const typed = ["short\r", `${NEW_PASSWORD}\r`, "something else\r", `${NEW_PASSWORD}\r`, `${NEW_PASSWORD}\r`];
    const { code, output } = await inTerminal(typed);
    expect(code).toBe(0);
    expect(output).toContain("shorter than 12 characters");
    expect(output).toContain("The two passwords differ");
    expect(output).not.toContain(NEW_PASSWORD);

    expect((await server.client.raw("GET", "/api/bots")).status).toBe(401);
    expect((await server.client.raw("POST", "/api/auth/login", { password: PASSWORD, deviceName: "x" })).status).toBe(401);
    await server.client.login(NEW_PASSWORD);
    expect((await server.client.bots()).bots.map((bot) => bot.name)).toEqual(["Main"]);
  });

  it("changes nothing when it is stopped before the second password", async () => {
    await setUpServer(server);
    const { code, output } = await inTerminal([`${NEW_PASSWORD}\r`, CTRL_C]);
    expect(code).toBe(1);
    expect(output).toContain("Nothing was changed");
    await server.client.bots();
    await server.client.login(PASSWORD);
  });

  it("changes nothing when it is stopped after the second password, while it waits for the database", async () => {
    await setUpServer(server);
    const writer = new DatabaseSync(path.join(server.root.dataDir, "server.db"));
    writer.exec("BEGIN IMMEDIATE");
    const child = startInTerminal(server.root.dataDir);
    child.stdout.on("data", (chunk) => {
      if (String(chunk).includes("again: ")) setTimeout(() => child.stdin.write(CTRL_C), 1000);
    });
    const { code, output } = await converse(child, [`${NEW_PASSWORD}\r`, `${NEW_PASSWORD}\r`]);
    writer.close();
    expect(code).toBe(1);
    expect(output).toContain("Stopped.\r\nNothing was changed.");
    await server.client.login(PASSWORD);
  });

  it.each(["SIGINT", "SIGTERM", "SIGHUP", "SIGQUIT"] as const)("stops cleanly on %s just before a paste, even when a second one interrupts the discarding", async (signal) => {
    await setUpServer(server);
    const child = startInTerminal(server.root.dataDir);
    const run = converse(child, []);
    await once(child.stdout, "data");
    const command = await childOf(await childOf(child.pid!));
    process.kill(command, signal);
    // The command now has a child of its own, which takes in the paste.
    const reader = await childOf(command);
    for (const pid of [reader, command]) process.kill(pid, signal);
    child.stdin.write(`${NEW_PASSWORD}\r${NEW_PASSWORD}\r`);

    const { code, output } = await run;
    expect(code).toBe(1);
    expect(output).toContain("Stopped.\r\nNothing was changed.");
    expect(output).not.toContain(NEW_PASSWORD);
    await server.client.login(PASSWORD);
  });

  it("stops on a signal after a shell has put the terminal back to normal, as it does on a suspend", async () => {
    await setUpServer(server);
    const child = startInTerminal(server.root.dataDir);
    const run = converse(child, []);
    await once(child.stdout, "data");
    const command = await childOf(await childOf(child.pid!));
    execFileSync("stty", ["-F", `/proc/${command}/fd/0`, "sane"]);
    process.kill(command, "SIGTERM");

    const { code, output } = await run;
    expect(code).toBe(1);
    expect(output).toContain("Nothing was changed.");
  });

  it("takes both passwords pasted at once, and keeps going after Ctrl-Z", async () => {
    await setUpServer(server);
    const { code, output } = await inTerminal([`${CTRL_Z}${NEW_PASSWORD}\r${NEW_PASSWORD}\r`]);
    expect(code).toBe(0);
    expect(output).not.toContain(NEW_PASSWORD);
    await server.client.login(NEW_PASSWORD);
  });

  it("counts characters the way setup does", async () => {
    await setUpServer(server);
    const longest = "\u{1f511}".repeat(600);
    const { code, output } = await inTerminal([`${"\u{1f511}".repeat(6)}\r`, `${longest}\r`, `${longest}\r`]);
    expect(output).toContain("shorter than 12 characters");
    expect(code).toBe(0);
    await server.client.login(longest);
  });

  it("explains a damaged database instead of crashing", async () => {
    const damaged = path.join(server.root.root, "damaged");
    mkdirSync(damaged);
    writeFileSync(path.join(damaged, "server.db"), "not a database".repeat(200));
    const { code, output } = await inTerminal([], damaged);
    expect(code).toBe(1);
    expect(output).toContain("The password couldn't be reset: file is not a database.\r\nNothing was changed.");
  });

  it("refuses a data folder without an owner, and creates nothing there", async () => {
    const empty = path.join(server.root.root, "elsewhere");
    for (const dataDir of [empty, server.root.dataDir]) {
      const { code, output } = await inTerminal([], dataDir);
      expect(code).toBe(1);
      expect(output).toContain(`No owner password is set in ${dataDir}`);
    }
    expect(existsSync(empty)).toBe(false);
  });

  it("refuses to read a password outside a terminal, where it would show", async () => {
    await setUpServer(server);
    const { code, output } = await converse(spawn(process.execPath, [COMMAND], { env: env(server.root.dataDir) }), []);
    expect(code).toBe(1);
    expect(output).toContain("Run this in a terminal");
  });
});
