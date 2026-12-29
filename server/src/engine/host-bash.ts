import { defineExtension, defineTool, section } from "@earendil-works/pi-durable";
import { createBashTool } from "@earendil-works/pi-durable/tools";
import type { HostShellBackend } from "./types.ts";

const DESCRIPTION = [
  "Execute a bash command on the owner's server itself, outside your sandbox, as the account Botsman runs under. It starts in that account's home folder.",
  "Use it only for what your sandbox can't reach, and use bash for everything else.",
  "Don't use sudo: it is blocked. Don't restart, stop, or update Botsman, since that ends this command and your reply.",
  "Output is cut the way bash cuts it. If it was cut, the full output is in a temp file on the server, which only host_bash can open. Optionally provide a timeout in seconds.",
].join(" ");

// The main bot's `host_bash` tool: Pi's own bash tool, run on the server instead of in the bot's sandbox.
export function hostBashExtension(hostShell: HostShellBackend) {
  const bash = createBashTool();
  const hostBash = defineTool({
    ...bash,
    name: "host_bash",
    description: DESCRIPTION,
    execute: async (args, api, context) => {
      // The owner can turn the shell off while a call waits for approval, or while its command runs.
      assertOn(hostShell);
      try {
        const env = await hostShell.env(context.abortSignal);
        return await bash.execute(args, Object.create(api, { env: { value: env } }), context);
      } catch (error) {
        assertOn(hostShell);
        throw error;
      }
    },
  });
  return defineExtension({
    name: "host-shell",
    sections: [section("host_shell", () => "The owner gave you host_bash, which runs commands on their server, outside your sandbox. Your other tools stay in the sandbox.")],
    tools: [hostBash],
  });
}

function assertOn(hostShell: HostShellBackend): void {
  if (!hostShell.isOn()) throw new Error("The owner turned off the host shell.");
}
