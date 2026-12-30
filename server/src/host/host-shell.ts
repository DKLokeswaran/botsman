import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { Connection, RemoteExecutionEnv } from "@earendil-works/pi-env";
import type { Config } from "../config.ts";
import { daemonProgram } from "../sandbox/daemon.ts";

const SYSTEM_PATH = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";
const STOP_TIMEOUT_MS = 5_000;
// What `systemctl` answers when a scope was already gone by the time it got to it.
const NOT_LOADED = 5;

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
  readonly #log: (message: string) => void;
  #connection: Connection | undefined;

  constructor(options: Pick<Config, "homeDir" | "dataDir" | "hostShellEnv">, log: (message: string) => void) {
    this.#homeDir = options.homeDir;
    this.#variables = Object.entries(options.hostShellEnv).map(([name, value]) => `${name}=${value}`);
    // The data folder tells this server's scopes from those of another server on the same account.
    this.#scopes = `botsman-host-${createHash("sha256").update(options.dataDir).digest("hex").slice(0, 12)}`;
    this.#log = log;
    // Ends whatever a crashed server left running.
    this.stop();
  }

  // The environment host commands run in, once the daemon is ready. The first command starts the daemon. A call
  // cancelled before then fails here, because the daemon's connection would still send its command.
  async env(signal: AbortSignal | undefined): Promise<RemoteExecutionEnv> {
    signal?.throwIfAborted();
    const connection = (this.#connection ??= new Connection({ command: async () => this.#command() }));
    await unlessAborted(connection.info(), signal);
    return new RemoteExecutionEnv({ connection, id: "host", cwd: this.#homeDir });
  }

  // Ends every host command at once, and answers whether systemd confirmed it. The next command starts a new scope.
  stop(): boolean {
    this.#connection?.close();
    this.#connection = undefined;
    const { status, stderr, error } = spawnSync("systemctl", ["--user", "stop", `${this.#scopes}-*.scope`], { encoding: "utf8", timeout: STOP_TIMEOUT_MS });
    const ended = status === 0 || status === NOT_LOADED;
    if (!ended) this.#log(`host shell: commands may still be running: ${error?.message ?? stderr.trim()}`);
    return ended;
  }

  #command(): string[] {
    const scope = `${this.#scopes}-${randomBytes(4).toString("hex")}.scope`;
    return [
      ...["env", "-i", `HOME=${this.#homeDir}`, `PATH=${SYSTEM_PATH}`, "SHELL=/bin/bash", ...this.#variables],
      ...["systemd-run", "--user", "--scope", "--quiet", "--collect", "--property=KillSignal=SIGKILL", `--unit=${scope}`],
      ...["setpriv", "--no-new-privs"],
      ...["bash", "-c", LOGIN_SHELL, "host", daemonProgram()],
    ];
  }
}

// Waits for the work, or fails as soon as the call is cancelled.
async function unlessAborted<T>(work: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (signal === undefined) return work;
  const { promise: aborted, reject } = Promise.withResolvers<never>();
  const onAbort = () => reject(signal.reason);
  signal.addEventListener("abort", onAbort, { once: true });
  return Promise.race([work, aborted]).finally(() => signal.removeEventListener("abort", onAbort));
}
