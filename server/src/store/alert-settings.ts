import { type AlertKind, AlertKinds, type AlertSettings, type AlertSettingsUpdate } from "@botsman/protocol";
import { type Database, readSetting, writeSetting } from "./database.ts";

const KEY = "alert_settings";

const ALL_ON = Object.fromEntries(AlertKinds.map((kind) => [kind, true])) as AlertSettings;

// The owner's alert choices, kept in server.db so every device shares them. Every kind starts on.
export class AlertSettingsStore {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  get(): AlertSettings {
    const stored = readSetting(this.#db, KEY);
    return stored === undefined ? ALL_ON : withKnownKinds(JSON.parse(stored) as Record<string, boolean>);
  }

  update(change: AlertSettingsUpdate): AlertSettings {
    const settings = { ...this.get(), ...definedOnly(change) };
    writeSetting(this.#db, KEY, JSON.stringify(settings));
    return settings;
  }

  wants(kind: AlertKind): boolean {
    return this.get()[kind];
  }
}

// The stored choices over the defaults. Settings saved before failed routine runs had their own switch start that switch
// with the choice saved for failed replies, and the next save keeps it as its own.
function withKnownKinds(stored: Record<string, boolean>): AlertSettings {
  return { ...ALL_ON, routine_failure: stored.failure ?? true, ...knownKinds(stored) };
}

// The stored choices for kinds that still exist, so a choice for a removed kind is left out.
function knownKinds(stored: Record<string, boolean>): Partial<AlertSettings> {
  return Object.fromEntries(Object.entries(stored).filter(([kind]) => (AlertKinds as readonly string[]).includes(kind)));
}

function definedOnly(change: AlertSettingsUpdate): Partial<AlertSettings> {
  return Object.fromEntries(Object.entries(change).filter(([, value]) => value !== undefined));
}
