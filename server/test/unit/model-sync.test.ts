import path from "node:path";
import { anthropicProvider } from "@earendil-works/pi-ai/providers/anthropic";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type ChatModel, ModelLists, type PublishedList } from "../../src/providers/model-lists.ts";
import { ModelSelectionStore } from "../../src/providers/model-selection.ts";
import { ModelSync } from "../../src/providers/model-sync.ts";
import { type Database, openDatabase } from "../../src/store/database.ts";
import { tempRoot } from "../helpers.ts";

const provider = anthropicProvider();
const builtIn = provider.getModels() as readonly ChatModel[];
const [first, second] = [builtIn[0]!, builtIn[1]!];
const added = (id: string): ChatModel => ({ ...first, id, name: id });

let root: ReturnType<typeof tempRoot>;
let db: Database;

beforeEach(() => {
  root = tempRoot();
  db = openDatabase(path.join(root.root, "server.db"));
});
afterEach(() => {
  vi.useRealTimers();
  db.close();
  root.cleanup();
});

// A sync whose next answer from pi.dev each test sets, as an installed server with this Pi version would run it.
function setUp(piVersion = "1.5.0") {
  const lists = new ModelLists(db, piVersion);
  const selection = new ModelSelectionStore(db, () => undefined);
  const seen = { changes: 0, logs: [] as string[], etags: [] as (string | null)[] };
  let answer: () => Promise<PublishedList | undefined>;
  const sync = new ModelSync({
    db,
    providers: [provider],
    lists,
    selection,
    onChange: () => (seen.changes += 1),
    log: (message) => seen.logs.push(message),
    fetchList: (_provider, etag) => {
      seen.etags.push(etag);
      return answer();
    },
  });
  const receive = async (next: () => Promise<PublishedList | undefined>) => {
    answer = next;
    await sync.sync();
  };
  const publish = (...models: ChatModel[]) => receive(async () => ({ models, etag: `"${models.length}"` }));
  const ids = () => lists.current(provider.id)?.models.map((model) => model.id);
  const selected = () => [...selection.selected(provider.id)].sort();
  return { sync, selection, seen, receive, publish, ids, selected };
}

describe("syncing the model lists", () => {
  it("adds and removes models, says so, and keeps the list through a restart", async () => {
    const { publish, ids, seen } = setUp();
    expect(ids()).toBeUndefined();
    await publish(first, added("new"));
    expect(ids()).toEqual([first.id, "new"]);
    expect(seen.changes).toBe(1);
    expect(setUp().ids()).toEqual([first.id, "new"]);
  });

  it("sends the last ETag, and changes nothing when the list is the same", async () => {
    const { publish, receive, ids, seen } = setUp();
    await publish(first);
    await receive(async () => undefined);
    expect(seen).toMatchObject({ changes: 1, etags: [null, '"1"'], logs: [] });
    expect(ids()).toEqual([first.id]);
  });

  it("keeps the last list and writes a log line when a sync fails", async () => {
    const { publish, receive, ids, seen } = setUp();
    await publish(first);
    await receive(async () => Promise.reject(new Error("the list is empty")));
    expect(ids()).toEqual([first.id]);
    expect(seen.changes).toBe(1);
    expect(seen.logs).toEqual(["the Anthropic model list wasn't updated: the list is empty"]);
  });

  it("ignores a list saved for another Pi version until the next sync", async () => {
    await setUp("1.5.0").publish(first);
    const upgraded = setUp("1.6.0");
    expect(upgraded.ids()).toBeUndefined();
    await upgraded.publish(first, second);
    expect(upgraded.seen.etags).toEqual([null]);
    expect(upgraded.ids()).toEqual([first.id, second.id]);
  });

  it("saves nothing once the server has stopped", async () => {
    const { sync, receive, ids, seen } = setUp();
    await receive(async () => {
      sync.stop();
      return { models: [first], etag: null };
    });
    expect(ids()).toBeUndefined();
    expect(seen).toMatchObject({ changes: 0, logs: [] });
  });
});

describe("trying a failed sync again", () => {
  const openai = openaiProvider();
  const day = 24 * 3_600_000;

  // A started sync in which Anthropic's download fails the given number of times, the providers it asked for, and the
  // minutes after the start at which it asked for Anthropic.
  function start(failures: number) {
    vi.useFakeTimers();
    const startedAt = Date.now();
    const asked: string[] = [];
    const minutes: number[] = [];
    const sync = new ModelSync({
      db,
      providers: [provider, openai],
      lists: new ModelLists(db),
      selection: new ModelSelectionStore(db, () => undefined),
      onChange: () => undefined,
      log: () => undefined,
      fetchList: async ({ id }) => {
        asked.push(id);
        if (id === provider.id) minutes.push((Date.now() - startedAt) / 60_000);
        if (id === provider.id && minutes.length <= failures) throw new Error("pi.dev answered 503");
        return { models: [first], etag: null };
      },
    });
    sync.start();
    return { sync, asked, minutes };
  }

  it("asks again only for the provider that failed, until it succeeds", async () => {
    const { sync, asked } = start(2);
    await vi.advanceTimersByTimeAsync(day / 2);
    expect(asked).toEqual([provider.id, openai.id, provider.id, provider.id]);
    sync.stop();
  });

  it("stops after five more tries, until the next daily sync", async () => {
    const { sync, asked, minutes } = start(Infinity);
    await vi.advanceTimersByTimeAsync(day - 1);
    // Each wait starts when the try before it failed: 1, 5, 15, 30, and 60 minutes.
    expect(minutes).toEqual([0, 1, 6, 21, 51, 111]);
    await vi.advanceTimersByTimeAsync(1);
    expect(asked.slice(-2)).toEqual([provider.id, openai.id]);
    sync.stop();
  });

  it("doesn't try again once the server has stopped", async () => {
    const { sync, asked } = start(Infinity);
    await vi.advanceTimersByTimeAsync(0);
    sync.stop();
    await vi.advanceTimersByTimeAsync(day / 2);
    expect(asked).toHaveLength(2);
  });
});

describe("selecting new models", () => {
  it("leaves them unselected until the owner turns the switch on, and then selects only models that arrive later", async () => {
    const { selection, publish, selected } = setUp();
    await publish(...builtIn, added("early"));
    expect(selected()).toEqual([]);
    selection.update(provider.id, { selectNewModels: true });
    expect(selected()).toEqual([]);
    await publish(...builtIn, added("early"), added("late"));
    expect(selected()).toEqual(["late"]);
  });

  it("counts a model as new on the first sync when Pi's built-in list lacks it", async () => {
    const { selection, publish, selected } = setUp();
    selection.update(provider.id, { selectNewModels: true });
    await publish(...builtIn, added("new"));
    expect(selected()).toEqual(["new"]);
  });

  it("compares with the last saved list after a Pi upgrade, so models the new Pi brings count as new", async () => {
    const before = setUp("1.5.0");
    before.selection.update(provider.id, { selectNewModels: true });
    await before.publish(first);
    const upgraded = setUp("1.6.0");
    await upgraded.publish(first, second);
    expect(upgraded.selected()).toEqual([second.id]);
  });

  it("selects a removed model again when it comes back", async () => {
    const { selection, publish, selected } = setUp();
    await publish(first, second);
    selection.update(provider.id, { select: [second.id] });
    await publish(first);
    await publish(first, second);
    expect(selected()).toEqual([second.id]);
  });
});
