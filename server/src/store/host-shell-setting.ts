import type { HostShellSetting } from "@botsman/protocol";
import { type Database, readSetting, writeSetting } from "./database.ts";

const KEY = "host_shell";

// Whether the owner turned on the main bot's host shell. It starts off.
export class HostShellSettingStore {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  get(): HostShellSetting {
    return { on: readSetting(this.#db, KEY) === "on" };
  }

  set(setting: HostShellSetting): void {
    writeSetting(this.#db, KEY, setting.on ? "on" : "off");
  }
}
