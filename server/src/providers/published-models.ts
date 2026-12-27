import { PI_AI_VERSION, type Provider } from "@earendil-works/pi-ai";
import { arr, bool, compile, int, lit, map, nullable, num, obj, opt, str } from "@earendil-works/pi-schema";
import { schemaErrorText } from "../errors.ts";
import type { ChatModel, PublishedList } from "./model-lists.ts";

const REQUEST_TIMEOUT_MS = 30_000;

// The fields of a model that every request or picker reads. Anything else pi.dev sends is kept as it is.
const PublishedModels = map(
  obj(
    {
      id: str({ minLength: 1 }),
      name: str({ minLength: 1 }),
      type: opt(lit("chat")),
      api: str({ minLength: 1 }),
      provider: str(),
      baseUrl: str(),
      reasoning: bool(),
      thinkingLevelMap: opt(map(nullable(str()))),
      input: arr(str()),
      cost: obj({ input: num(), output: num(), cacheRead: num(), cacheWrite: num() }, { open: true }),
      contextWindow: int({ minimum: 1 }),
      maxTokens: int({ minimum: 1 }),
    },
    { open: true },
  ),
);
const publishedModels = compile(PublishedModels);

// Downloads a provider's list, or gives undefined when it still has this ETag.
export type FetchModelList = (provider: Provider, etag: string | null, signal: AbortSignal) => Promise<PublishedList | undefined>;

// The list pi.dev publishes for the installed Pi version. The request says only that version and the provider.
export const fetchPublishedList: FetchModelList = async (provider, etag, signal) => {
  const response = await fetch(`https://pi.dev/api/models/providers/${provider.id}?pi-version=${PI_AI_VERSION}`, {
    headers: etag === null ? {} : { "if-none-match": etag },
    signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
  });
  if (response.status === 304) return undefined;
  if (!response.ok) throw new Error(`pi.dev answered ${response.status}`);
  return { models: readPublishedModels(provider, await response.json()), etag: response.headers.get("etag") };
};

// The models in a pi.dev response. An empty list or one bad entry refuses the whole response. Requests to a model carry
// the owner's key, so a model must be on a host that Pi's built-in list already uses for the provider.
export function readPublishedModels(provider: Provider, body: unknown): ChatModel[] {
  if (!publishedModels.check(body)) throw new Error(`the list is malformed: ${schemaErrorText(publishedModels.errors(body).slice(0, 3))}`);
  const entries = Object.entries(body);
  if (entries.length === 0) throw new Error("the list is empty");
  const hosts = new Set(provider.getModels().map((model) => new URL(model.baseUrl).origin));
  const wrong = entries.find(([id, model]) => model.id !== id || model.provider !== provider.id || !hosts.has(originOf(model.baseUrl)));
  if (wrong !== undefined) throw new Error(`the entry for ${wrong[0]} has the wrong id, provider, or host`);
  return entries.map(([, model]) => model as ChatModel);
}

function originOf(url: string): string {
  return URL.canParse(url) ? new URL(url).origin : "";
}
