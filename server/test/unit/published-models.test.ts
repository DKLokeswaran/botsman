import { anthropicProvider } from "@earendil-works/pi-ai/providers/anthropic";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchPublishedList, readPublishedModels } from "../../src/providers/published-models.ts";

const provider = anthropicProvider();
const model = provider.getModels()[0]!;
const list = (change: object = {}) => ({ [model.id]: { ...model, ...change } });

describe("a list from pi.dev", () => {
  it("is read with every field kept", () => {
    expect(readPublishedModels(provider, list({ later: { field: 1 } }))).toEqual([{ ...model, later: { field: 1 } }]);
  });

  it("is refused when it is empty, malformed, or names another provider or host", () => {
    for (const body of [null, [], "models", {}]) expect(() => readPublishedModels(provider, body)).toThrow();
    for (const change of [{ contextWindow: 0 }, { cost: {} }, { name: undefined }, { type: "image" }, { id: "other" }, { provider: "openai" }, { baseUrl: "https://example.com" }, { baseUrl: "nowhere" }])
      expect(() => readPublishedModels(provider, { ...list(), ...list(change) }), JSON.stringify(change)).toThrow();
  });
});

describe("the request to pi.dev", () => {
  afterEach(() => vi.unstubAllGlobals());

  const answer = (response: Response) => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => response);
    vi.stubGlobal("fetch", fetch);
    return fetch;
  };
  const signal = new AbortController().signal;

  it("names the provider and the installed Pi version, and returns the list with its ETag", async () => {
    const fetch = answer(new Response(JSON.stringify(list()), { headers: { etag: '"one"' } }));
    expect(await fetchPublishedList(provider, null, signal)).toEqual({ models: [model], etag: '"one"' });
    expect(fetch.mock.calls[0]![0]).toMatch(/^https:\/\/pi\.dev\/api\/models\/providers\/anthropic\?pi-version=\d+\.\d+\.\d+$/);
  });

  it("sends the last ETag, and gives nothing for an unchanged list", async () => {
    const fetch = answer(new Response(null, { status: 304 }));
    expect(await fetchPublishedList(provider, '"one"', signal)).toBeUndefined();
    expect(fetch.mock.calls[0]![1].headers).toEqual({ "if-none-match": '"one"' });
  });

  it("fails on an error answer", async () => {
    answer(new Response("down", { status: 503 }));
    await expect(fetchPublishedList(provider, null, signal)).rejects.toThrow("503");
  });
});
