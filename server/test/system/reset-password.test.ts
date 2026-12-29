import { type ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PASSWORD, setUpServer, startTestServer, type TestServer } from "../helpers.ts";

const COMMAND = path.join(import.meta.dirname, "..", "..", "src", "reset-password-cli.ts");
const NEW_PASSWORD = "a brand new password";
const CTRL_C = "\u0003";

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

  // Runs the command in a terminal, which `script` provides.
  const inTerminal = (answers: readonly string[], dataDir = server.root.dataDir) =>
    converse(spawn("script", ["-qec", `"${process.execPath}" "${COMMAND}"`, "/dev/null"], { env: env(dataDir) }), answers);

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
