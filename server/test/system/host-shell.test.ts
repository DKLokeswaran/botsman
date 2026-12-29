import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ChatMessage } from "@botsman/protocol";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { hostShellWorks, isRunning, SCRIPT_MODEL_REF, setUpServer, startTestServer, type TestServer, waitForApproval } from "../helpers.ts";

const WAIT = { timeout: 15_000, interval: 50 };
// A profile that talks and reads must not get between the server and the shell.
const PROFILE = 'echo "welcome"\nread -r answer\nexport FROM_PROFILE=yes\n';
const hostBash = (command: string) => `tool host_bash ${JSON.stringify({ command })}`;

type ToolResult = Extract<ChatMessage, { type: "tool_result" }>;

describe.skipIf(!hostShellWorks())("host shell", () => {
  let server: TestServer;
  let mainBot: string;

  beforeAll(async () => {
    vi.stubEnv("BOTSMAN_LEAK", "leaked");
    server = await startTestServer();
    writeFileSync(path.join(server.root.home, ".profile"), PROFILE);
    mainBot = await setUpServer(server);
  });

  beforeEach(async () => {
    await server.client.updateBot(mainBot, { permissionMode: "off" });
    await server.client.setHostShell(true);
  });

  afterEach(async () => {
    await server.client.setHostShell(false);
  });

  afterAll(async () => {
    await server.botsman.stop();
    server.root.cleanup();
    vi.unstubAllEnvs();
  });

  async function toolResults(botId = mainBot): Promise<ToolResult[]> {
    return (await server.client.chat(botId)).messages.filter((message) => message.type === "tool_result");
  }

  // Sends a message that calls a tool, and waits for the call's result and the reply after it.
  async function resultOf(text: string, botId = mainBot): Promise<ToolResult> {
    const before = (await toolResults(botId)).length;
    await server.client.send(botId, text);
    return nextResult(before, botId);
  }

  async function nextResult(before: number, botId = mainBot): Promise<ToolResult> {
    return vi.waitFor(async () => {
      const { messages } = await server.client.chat(botId);
      const result = messages.filter((message) => message.type === "tool_result")[before];
      if (result === undefined || messages.at(-1)?.type !== "assistant") throw new Error("no reply yet");
      return result;
    }, WAIT);
  }

  it("starts off, and the main bot has no host_bash until the owner turns it on", async () => {
    const fresh = await startTestServer();
    expect(fresh.botsman.services.hostShellSetting.get()).toEqual({ on: false });
    await fresh.botsman.stop();
    fresh.root.cleanup();
    await server.client.setHostShell(false);
    expect(await resultOf(hostBash("echo reached"))).toMatchObject({ isError: true, output: expect.not.stringContaining("reached") });
    await server.client.setHostShell(true);
    expect(await resultOf(hostBash("echo reached"))).toMatchObject({ isError: false, output: expect.stringContaining("reached") });
  });

  it("never gives another bot the tool", async () => {
    const other = await server.client.createBot({ name: "Other", defaultModel: SCRIPT_MODEL_REF });
    await server.client.updateBot(other.id, { permissionMode: "off" });
    expect(await resultOf(hostBash("echo reached"), other.id)).toMatchObject({ isError: true, output: expect.not.stringContaining("reached") });
  });

  it("runs in the account's home with its login shell, and without the server's own variables", async () => {
    const { output } = await resultOf(hostBash('pwd; echo "profile=$FROM_PROFILE leak=[$BOTSMAN_LEAK]"; test -e /var && echo "sees /var"'));
    expect(output).toContain(server.root.home);
    expect(output).toContain("profile=yes leak=[]");
    expect(output).toContain("sees /var");
    expect(output).not.toContain("welcome");
  });

  it("can't gain privileges, so sudo is refused", async () => {
    const { output } = await resultOf(hostBash("grep NoNewPrivs /proc/self/status; sudo -n true 2>&1"));
    expect(output).toMatch(/NoNewPrivs:\s+1/);
    expect(output).toContain("no new privileges");
  });

  it("asks in Manual mode, and refuses a waiting call once the owner turns the shell off", async () => {
    await server.client.updateBot(mainBot, { permissionMode: "manual" });
    const before = (await toolResults()).length;
    await server.client.send(mainBot, hostBash("echo reached"));
    const first = await waitForApproval(server.client, mainBot);
    expect(first.toolName).toBe("host_bash");
    await server.client.answerApproval(first.id, "allow_once");
    expect(await nextResult(before)).toMatchObject({ isError: false, output: expect.stringContaining("reached") });

    await server.client.send(mainBot, hostBash("echo reached"));
    const second = await waitForApproval(server.client, mainBot);
    await server.client.setHostShell(false);
    await server.client.answerApproval(second.id, "allow_once");
    expect(await nextResult(before + 1)).toMatchObject({ isError: true, output: expect.not.stringContaining("reached") });
  });

  it("cuts off a running command when turned off, and tells the bot why, with the output so far", async () => {
    const before = (await toolResults()).length;
    await server.client.send(mainBot, hostBash("echo partial; setsid sleep 3075 > /dev/null 2>&1 < /dev/null & sleep 3076"));
    await vi.waitFor(() => expect(isRunning("^sleep 3075") && isRunning("^sleep 3076")).toBe(true), WAIT);
    await server.client.setHostShell(false);
    const result = await nextResult(before);
    expect(result.isError).toBe(true);
    expect(result.output).toContain("partial");
    expect(result.output).toContain("The owner turned off the host shell");
    expect(isRunning("^sleep 307[56]")).toBe(false);
  });

  it("ends every host command on Stop, and works again after", async () => {
    await server.client.send(mainBot, hostBash("setsid sleep 3077 > /dev/null 2>&1 < /dev/null & sleep 3078"));
    await vi.waitFor(() => expect(isRunning("^sleep 3077") && isRunning("^sleep 3078")).toBe(true), WAIT);
    await server.client.stop(mainBot);
    await vi.waitFor(() => expect(isRunning("^sleep 307[78]")).toBe(false), WAIT);
    expect(await resultOf(hostBash("echo again"))).toMatchObject({ isError: false, output: expect.stringContaining("again") });
  });

  it("never runs a command stopped while the shell was still starting, and doesn't wait for the start", async () => {
    const profile = path.join(server.root.home, ".profile");
    const marker = path.join(server.root.home, "ran");
    writeFileSync(profile, `${PROFILE}sleep 6.079\n`);
    await server.client.send(mainBot, hostBash(`touch ${marker}`));
    await vi.waitFor(() => expect(isRunning("^sleep 6.079")).toBe(true), WAIT);
    const stopping = Date.now();
    await server.client.stop(mainBot);
    expect(Date.now() - stopping).toBeLessThan(4_000);
    expect(isRunning("^sleep 6.079")).toBe(false);
    writeFileSync(profile, PROFILE);
    expect(await resultOf(hostBash("echo again"))).toMatchObject({ isError: false });
    expect(existsSync(marker)).toBe(false);
  });

  it("tells the owner when systemd doesn't confirm that commands ended, and still turns off", async () => {
    const programs = path.join(server.root.root, "failing");
    mkdirSync(programs);
    writeFileSync(path.join(programs, "systemctl"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    const systemPath = process.env.PATH!;
    vi.stubEnv("PATH", `${programs}:${systemPath}`);
    await expect(server.client.setHostShell(false)).rejects.toThrow("may still be running");
    vi.stubEnv("PATH", systemPath);
    expect(server.botsman.services.hostShellSetting.get()).toEqual({ on: false });
    expect(await resultOf(hostBash("echo reached"))).toMatchObject({ isError: true, output: expect.not.stringContaining("reached") });
  });

  it("gives routine runs the tool while it is on", async () => {
    const routine = await server.client.createRoutine({ botId: mainBot, name: "Disk check", prompt: hostBash("echo from-routine"), schedule: { kind: "daily", time: "07:00" }, timeZone: "UTC" });
    await server.client.runRoutine(routine.id);
    await vi.waitFor(async () => {
      const posted = (await server.client.chat(mainBot)).messages.find((message) => message.type === "routine_result");
      expect(posted?.text).toContain("from-routine");
    }, WAIT);
  });
});
