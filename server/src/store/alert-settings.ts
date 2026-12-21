import { type AlertKind, AlertKinds, type AlertSettings, type AlertSettingsUpdate } from "@botsman/protocol";
import { type Database, readSetting, writeSetting } from "./database.ts";

const KEY = "alert_settings";
const ON_SINCE_KEY = "alert_settings_on_since";

const ALL_ON = Object.fromEntries(AlertKinds.map((kind) => [kind, true])) as AlertSettings;

// The owner's alert choices, kept in server.db so every device shares them. Every kind starts on.
export class AlertSettingsStore {
  readonly #db: Database;
  readonly #now: () => number;

  constructor(db: Database, now: () => number = Date.now) {
    this.#db = db;
    this.#now = now;
  }

  get(): AlertSettings {
    const stored = readSetting(this.#db, KEY);
    return stored === undefined ? ALL_ON : { ...ALL_ON, ...(JSON.parse(stored) as Partial<AlertSettings>) };
  }

  update(change: AlertSettingsUpdate): AlertSettings {
    const before = this.get();
    const settings = { ...before, ...definedOnly(change) };
    writeSetting(this.#db, KEY, JSON.stringify(settings));
    this.#noteTurnedOn(before, settings);
    return settings;
  }

  wants(kind: AlertKind): boolean {
    return this.get()[kind];
  }

  // When a kind was last turned on, or undefined while it is off. A kind never turned off has been on from the start.
  onSince(kind: AlertKind): number | undefined {
    return this.wants(kind) ? (this.#onSince()[kind] ?? 0) : undefined;
  }

  // Remembers when each kind that was off is turned on, so nothing that happened while it was off is sent later.
  #noteTurnedOn(before: AlertSettings, after: AlertSettings): void {
    const turnedOn = AlertKinds.filter((kind) => !before[kind] && after[kind]);
    if (turnedOn.length === 0) return;
    const onSince = { ...this.#onSince(), ...Object.fromEntries(turnedOn.map((kind) => [kind, this.#now()])) };
    writeSetting(this.#db, ON_SINCE_KEY, JSON.stringify(onSince));
  }

  #onSince(): Partial<Record<AlertKind, number>> {
    const stored = readSetting(this.#db, ON_SINCE_KEY);
    return stored === undefined ? {} : (JSON.parse(stored) as Partial<Record<AlertKind, number>>);
  }
}

function definedOnly(change: AlertSettingsUpdate): Partial<AlertSettings> {
  return Object.fromEntries(Object.entries(change).filter(([, value]) => value !== undefined));
}
