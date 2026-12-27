import type { Provider } from "@earendil-works/pi-ai";
import { type Database, transaction } from "../store/database.ts";
import type { ModelLists, PublishedList } from "./model-lists.ts";
import type { ModelSelectionStore } from "./model-selection.ts";
import { type FetchModelList, fetchPublishedList } from "./published-models.ts";

const SYNC_EVERY_MS = 24 * 3_600_000;

export type ModelSyncParts = {
  readonly db: Database;
  // The providers to sync, with the lists built into Pi.
  readonly providers: readonly Provider[];
  readonly lists: ModelLists;
  readonly selection: ModelSelectionStore;
  readonly onChange: () => void;
  readonly log: (message: string) => void;
  readonly fetchList?: FetchModelList;
};

// Keeps each provider's list equal to the one pi.dev publishes for the installed Pi version, checked at startup and then
// once a day. A failed check, or a bad response, keeps the last list.
export class ModelSync {
  readonly #parts: ModelSyncParts;
  readonly #fetchList: FetchModelList;
  readonly #stopped = new AbortController();
  #timer: ReturnType<typeof setInterval> | undefined;

  constructor(parts: ModelSyncParts) {
    this.#parts = parts;
    this.#fetchList = parts.fetchList ?? fetchPublishedList;
  }

  start(): void {
    void this.sync();
    this.#timer = setInterval(() => void this.sync(), SYNC_EVERY_MS);
    this.#timer.unref();
  }

  async sync(): Promise<void> {
    await Promise.all(this.#parts.providers.map((provider) => this.#syncProvider(provider)));
  }

  stop(): void {
    clearInterval(this.#timer);
    this.#stopped.abort();
  }

  async #syncProvider(provider: Provider): Promise<void> {
    const { lists, log } = this.#parts;
    const { signal } = this.#stopped;
    try {
      const list = await this.#fetchList(provider, lists.current(provider.id)?.etag ?? null, signal);
      // The database is closed once the server stops.
      if (signal.aborted) return;
      if (list === undefined) lists.markSynced(provider.id);
      else this.#replaceList(provider, list);
    } catch (error) {
      if (!signal.aborted) log(`the ${provider.name} model list wasn't updated: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // Saves the list, and selects the models that weren't on the one before it when the owner wants new ones selected.
  #replaceList(provider: Provider, list: PublishedList): void {
    const { db, lists, selection, onChange } = this.#parts;
    const before = lists.lastIds(provider.id) ?? new Set(provider.getModels().map((model) => model.id));
    const added = list.models.map((model) => model.id).filter((id) => !before.has(id));
    transaction(db, () => {
      if (selection.selectsNewModels(provider.id)) selection.select(provider.id, added);
      lists.save(provider.id, list);
    });
    onChange();
  }
}
