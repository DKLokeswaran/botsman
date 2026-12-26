import type { ModelSelectionUpdate } from "@botsman/protocol";
import { type Database, type Row, transaction } from "../store/database.ts";

// The models the owner chose for the pickers, kept in server.db so every device shares them. None are chosen at first.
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

  update(providerId: string, change: ModelSelectionUpdate): void {
    const add = this.#db.prepare("INSERT OR IGNORE INTO selected_models (provider_id, model_id) VALUES (?, ?)");
    const remove = this.#db.prepare("DELETE FROM selected_models WHERE provider_id = ? AND model_id = ?");
    transaction(this.#db, () => {
      for (const modelId of change.select ?? []) add.run(providerId, modelId);
      for (const modelId of change.unselect ?? []) remove.run(providerId, modelId);
    });
    this.#onChange();
  }
}
