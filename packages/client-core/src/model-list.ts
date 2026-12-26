import type { ModelInfo } from "@botsman/protocol";
import { Store } from "./store.ts";

// The models of every connected provider. `loading` is true only until the first load ends, and `error` says why the
// last load failed.
export type ModelListState = { models: ModelInfo[]; loading: boolean; error: string | undefined };

const NOT_LOADED: ModelListState = { models: [], loading: true, error: undefined };

// The app's one copy of the server's model list, kept in memory so every screen shows it at once. A refresh leaves the
// current models in place until the new ones arrive, and a failed one keeps them.
export class ModelListCache {
  readonly state = new Store<ModelListState>(NOT_LOADED);
  readonly #load: () => Promise<ModelInfo[]>;
  #lastRefresh = 0;

  constructor(load: () => Promise<ModelInfo[]>) {
    this.#load = load;
  }

  // Loads the list again. Only the newest refresh counts, so a slow older answer never replaces a newer one.
  async refresh(): Promise<void> {
    const refresh = ++this.#lastRefresh;
    const next = await this.#load().then(
      (models) => ({ models, loading: false, error: undefined }),
      (caught: unknown) => ({ models: this.state.get().models, loading: false, error: caught instanceof Error ? caught.message : "Couldn't load" }),
    );
    if (refresh === this.#lastRefresh) this.state.set(next);
  }

  // Tries again after a failed load.
  retry(): void {
    if (this.state.get().error !== undefined) void this.refresh();
  }

  // Forgets the list, and any load still on its way.
  clear(): void {
    this.#lastRefresh += 1;
    this.state.set(NOT_LOADED);
  }
}
