import { type Api, type Model, PI_AI_VERSION } from "@earendil-works/pi-ai";
import type { Database, Row } from "../store/database.ts";

export type ChatModel = Model<Api>;

// One provider's list as pi.dev published it, and the ETag that tells whether it has changed since.
export type PublishedList = { readonly models: readonly ChatModel[]; readonly etag: string | null };

// The model lists synced from pi.dev, kept in server.db so a restart works offline. Only a list saved for the installed
// Pi version is served.
export class ModelLists {
  readonly #db: Database;
  readonly #piVersion: string;
  readonly #current: Map<string, PublishedList>;

  constructor(db: Database, piVersion: string = PI_AI_VERSION) {
    this.#db = db;
    this.#piVersion = piVersion;
    const rows = db.prepare("SELECT provider_id, models, etag FROM model_lists WHERE pi_version = ?").all(piVersion) as Row[];
    this.#current = new Map(rows.map((row) => [String(row.provider_id), { models: savedModels(row), etag: row.etag === null ? null : String(row.etag) }]));
  }

  // The list for the installed Pi version, or undefined until the first sync.
  current(providerId: string): PublishedList | undefined {
    return this.#current.get(providerId);
  }

  // The ids on the provider's last saved list, whichever Pi version it was for.
  lastIds(providerId: string): ReadonlySet<string> | undefined {
    const row = this.#db.prepare("SELECT models FROM model_lists WHERE provider_id = ?").get(providerId) as Row | undefined;
    return row === undefined ? undefined : new Set(savedModels(row).map((model) => model.id));
  }

  save(providerId: string, list: PublishedList): void {
    this.#db
      .prepare("INSERT OR REPLACE INTO model_lists (provider_id, pi_version, models, etag, synced_at) VALUES (?, ?, ?, ?, ?)")
      .run(providerId, this.#piVersion, JSON.stringify(list.models), list.etag, Date.now());
    this.#current.set(providerId, list);
  }

  // Records a sync that found the list unchanged.
  markSynced(providerId: string): void {
    this.#db.prepare("UPDATE model_lists SET synced_at = ? WHERE provider_id = ?").run(Date.now(), providerId);
  }
}

function savedModels(row: Row): ChatModel[] {
  return JSON.parse(String(row.models)) as ChatModel[];
}
