import type { Health } from "@botsman/protocol";
import { describe, expect, it } from "vitest";
import { serverUpdate, serverUpdateSteps, serverVersionLine } from "../src/index.ts";

const health = (fields: Partial<Health>): Health => ({ ok: true, version: "0.2.0", protocol: { oldest: 1, current: 1 }, sandbox: { ok: true, reason: null }, ...fields });

describe("server version", () => {
  it("names the branch and commit a preview server runs", () => {
    expect(serverVersionLine(health({}))).toBe("Server 0.2.0");
    expect(serverVersionLine(health({ preview: true, branch: "fix-login", commit: "abc1234" }))).toBe("Server 0.2.0 · Preview of fix-login at abc1234");
    expect(serverVersionLine(health({ preview: true }))).toBe("Server 0.2.0 · Preview");
  });

  it("offers a newer release, but never to a preview server", () => {
    expect(serverUpdate(health({ latestVersion: "0.10.0" }))).toBe("0.10.0");
    expect(serverUpdate(health({ latestVersion: "0.2.0" }))).toBeUndefined();
    expect(serverUpdate(health({}))).toBeUndefined();
    expect(serverUpdate(health({ latestVersion: "0.3.0", preview: true }))).toBeUndefined();
  });

  it("gives the command that updates the server", () => {
    const command = "curl -fsSL https://github.com/DKLokeswaran/botsman/releases/download/updates/install.sh | bash";
    expect(serverUpdateSteps(health({ latestVersion: "0.3.0", repository: "DKLokeswaran/botsman" }))).toEqual({ text: "Server 0.3.0 is available. To update, run this on the server:", command });
    expect(serverUpdateSteps(undefined)).toEqual({ text: "To update, run this on the server:", command });
  });

  it("sends a server that runs from a clone to the clone's own script, which knows the repo it came from", () => {
    expect(serverUpdateSteps(health({ latestVersion: "0.3.0" }))).toEqual({ text: "Server 0.3.0 is available. To update, run this in the Botsman folder on the server:", command: "deploy/install.sh" });
  });

  it("tells a preview server to move to the newest preview build, never to the real server's release", () => {
    expect(serverUpdateSteps(health({ preview: true, branch: "fix-login", latestVersion: "0.3.0" }))).toEqual({
      text: "To update this preview server, run this on the server:",
      command: "curl -fsSL https://github.com/DKLokeswaran/botsman/releases/download/preview/install.sh | bash -s -- --preview",
    });
  });

  it("keeps a fork's server on the fork, and never puts an odd repo name in the command", () => {
    expect(serverUpdateSteps(health({ repository: "someone/botsman.fork" })).command).toContain("https://github.com/someone/botsman.fork/releases/");
    expect(serverUpdateSteps(health({ repository: "x/y; id" })).command).toContain("https://github.com/DKLokeswaran/botsman/releases/");
  });
});
