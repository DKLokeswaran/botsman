import type { ModelSelectionUpdate } from "@botsman/protocol";
import { type Database, type Row, transaction } from "../store/database.ts";

// The models the owner chose for the pickers, and whether each provider's new models are chosen as they arrive. Kept in
// server.db so every device shares them.
export class ModelSelectionStore {
  readonly #db: Database;
  readonly #onChange: () => void;

  constructor(db: Database, onChange: () => void) {
    this.#db = db;
    this.#onChange = onChange;
  }

  // The ids of one provider's selected models.
  selected(providerId: string): ReadonlySet<string> {
    const rows = this.#db.prepare("SELECT model_id FROM selected_models WHERE provider_id = ?").all(providerId) as Row[];
    return new Set(rows.map((row) => String(row.model_id)));
  }

  // Off until the owner turns it on.
  selectsNewModels(providerId: string): boolean {
    const row = this.#db.prepare("SELECT select_new_models FROM provider_model_settings WHERE provider_id = ?").get(providerId) as Row | undefined;
    return row?.select_new_models === 1;
  }

  // Adds to the selection as part of the caller's own transaction, without announcing it.
  select(providerId: string, modelIds: readonly string[]): void {
    const add = this.#db.prepare("INSERT OR IGNORE INTO selected_models (provider_id, model_id) VALUES (?, ?)");
    for (const modelId of modelIds) add.run(providerId, modelId);
  }

  update(providerId: string, change: ModelSelectionUpdate): void {
    const remove = this.#db.prepare("DELETE FROM selected_models WHERE provider_id = ? AND model_id = ?");
    transaction(this.#db, () => {
      this.select(providerId, change.select ?? []);
      for (const modelId of change.unselect ?? []) remove.run(providerId, modelId);
      if (change.selectNewModels !== undefined) this.#saveSelectsNewModels(providerId, change.selectNewModels);
    });
    this.#onChange();
  }

  #saveSelectsNewModels(providerId: string, on: boolean): void {
    this.#db.prepare("INSERT OR REPLACE INTO provider_model_settings (provider_id, select_new_models) VALUES (?, ?)").run(providerId, on ? 1 : 0);
  }
}
