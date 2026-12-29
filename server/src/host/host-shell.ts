import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { Connection, RemoteExecutionEnv } from "@earendil-works/pi-env";
import type { Config } from "../config.ts";
import { daemonProgram } from "../sandbox/daemon.ts";

const SYSTEM_PATH = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";

// Starts the daemon from a login shell, so commands get the account's own PATH. The account's profile runs without the
// daemon's input and output, since anything it read or printed there would break the connection.
const LOGIN_SHELL = `exec bash -lc 'exec "$@" <&3 >&4 3<&- 4>&-' host "$@" 3<&0 4>&1 </dev/null >/dev/null`;

// Runs commands on the server itself, as the server's account, for the main bot's `host_bash` tool. They run in a
// systemd scope of their own, so stopping ends all of them, including any that left their process group. They can't
// gain privileges, so sudo refuses to run.
export class HostShell {
  readonly #homeDir: string;
  readonly #variables: string[];
  readonly #scopes: string;
  #connection: Connection | undefined;

  constructor(options: Pick<Config, "homeDir" | "dataDir" | "hostShellEnv">) {
    this.#homeDir = options.homeDir;
    this.#variables = Object.entries(options.hostShellEnv).map(([name, value]) => `${name}=${value}`);
    // The data folder tells this server's scopes from those of another server on the same account.
    this.#scopes = `botsman-host-${createHash("sha256").update(options.dataDir).digest("hex").slice(0, 12)}`;
    // Ends whatever a crashed server left running.
    this.stop();
  }

  // The environment host commands run in. The daemon starts on the first command.
  env(): RemoteExecutionEnv {
    this.#connection ??= new Connection({ command: async () => this.#command() });
    return new RemoteExecutionEnv({ connection: this.#connection, id: "host", cwd: this.#homeDir });
  }

  // Ends every host command at once. The next one starts a new scope.
  stop(): void {
    this.#connection?.close();
    this.#connection = undefined;
    spawnSync("systemctl", ["--user", "kill", "--signal=SIGKILL", `${this.#scopes}-*.scope`], { stdio: "ignore", timeout: 5_000 });
  }

  #command(): string[] {
    const scope = `${this.#scopes}-${randomBytes(4).toString("hex")}.scope`;
    return [
      ...["env", "-i", `HOME=${this.#homeDir}`, `PATH=${SYSTEM_PATH}`, "SHELL=/bin/bash", ...this.#variables],
      ...["systemd-run", "--user", "--scope", "--quiet", "--collect", `--unit=${scope}`],
      ...["setpriv", "--no-new-privs"],
      ...["bash", "-c", LOGIN_SHELL, "host", daemonProgram()],
    ];
  }
}
