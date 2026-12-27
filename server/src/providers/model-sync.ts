import type { Provider } from "@earendil-works/pi-ai";
import { type Database, transaction } from "../store/database.ts";
import type { ModelLists, PublishedList } from "./model-lists.ts";
import type { ModelSelectionStore } from "./model-selection.ts";
import { type FetchModelList, fetchPublishedList } from "./published-models.ts";

const SYNC_EVERY_MS = 24 * 3_600_000;
const MINUTE_MS = 60_000;
// How long to wait before each new try of the providers whose sync failed. After the last one, the next daily sync is next.
const RETRY_DELAYS_MS = [1, 5, 15, 30, 60].map((minutes) => minutes * MINUTE_MS);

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
// once a day. A failed check, or a bad response, keeps the last list and is tried again a few times.
export class ModelSync {
  readonly #parts: ModelSyncParts;
  readonly #fetchList: FetchModelList;
  readonly #stopped = new AbortController();
  #timer: ReturnType<typeof setInterval> | undefined;
  #retryTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(parts: ModelSyncParts) {
    this.#parts = parts;
    this.#fetchList = parts.fetchList ?? fetchPublishedList;
  }

  start(): void {
    void this.#syncWithRetries(this.#parts.providers, RETRY_DELAYS_MS);
    this.#timer = setInterval(() => void this.#syncWithRetries(this.#parts.providers, RETRY_DELAYS_MS), SYNC_EVERY_MS);
    this.#timer.unref();
  }

  // Syncs the providers once, all of them unless told which, and gives those that failed.
  async sync(providers = this.#parts.providers): Promise<Provider[]> {
    const synced = await Promise.all(providers.map((provider) => this.#syncProvider(provider)));
    return providers.filter((_, index) => !synced[index]);
  }

  stop(): void {
    clearInterval(this.#timer);
    clearTimeout(this.#retryTimer);
    this.#stopped.abort();
  }

  // Syncs the providers, then only those that failed, after each delay in turn.
  async #syncWithRetries(providers: readonly Provider[], [delay, ...laterDelays]: readonly number[]): Promise<void> {
    const failed = await this.sync(providers);
    if (failed.length === 0 || delay === undefined || this.#stopped.signal.aborted) return;
    this.#retryTimer = setTimeout(() => void this.#syncWithRetries(failed, laterDelays), delay);
    this.#retryTimer.unref();
  }

  // Whether the provider's list is now up to date.
  async #syncProvider(provider: Provider): Promise<boolean> {
    const { lists, log } = this.#parts;
    const { signal } = this.#stopped;
    try {
      const list = await this.#fetchList(provider, lists.current(provider.id)?.etag ?? null, signal);
      // The database is closed once the server stops.
      if (signal.aborted) return false;
      if (list === undefined) lists.markSynced(provider.id);
      else this.#replaceList(provider, list);
      return true;
    } catch (error) {
      if (!signal.aborted) log(`the ${provider.name} model list wasn't updated: ${error instanceof Error ? error.message : String(error)}`);
      return false;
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
