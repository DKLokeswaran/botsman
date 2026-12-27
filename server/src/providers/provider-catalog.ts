import type { ModelInfo, ModelSelectionUpdate, Provider as ProviderView } from "@botsman/protocol";
import { createModels, type CredentialStore, getSupportedThinkingLevels, type MutableModels, type Provider } from "@earendil-works/pi-ai";
import { registerBunOAuthFlows } from "@earendil-works/pi-ai/bun-oauth";
import { anthropicProvider } from "@earendil-works/pi-ai/providers/anthropic";
import { githubCopilotProvider } from "@earendil-works/pi-ai/providers/github-copilot";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
import { opencodeGoProvider } from "@earendil-works/pi-ai/providers/opencode-go";
import { openrouterProvider } from "@earendil-works/pi-ai/providers/openrouter";
import { badRequest, notFound } from "../errors.ts";
import type { ModelSelectionStore } from "./model-selection.ts";

// Pi loads its sign-ins from separate files by default, which an installed server, packed into one file, doesn't have.
// This builds them in. Pi named it after Bun, but it works on Node too.
registerBunOAuthFlows();

type Method = "api_key" | "oauth";

type ProviderEntry = { readonly provider: Provider; readonly methods: readonly Method[] };

// The first providers, with the connection methods docs/decisions/permissions.md lists. Anthropic's sign-in is
// left out: the Claude subscription replaces it.
function firstProviders(): ProviderEntry[] {
  return [
    { provider: opencodeGoProvider(), methods: ["api_key"] },
    { provider: anthropicProvider(), methods: ["api_key"] },
    { provider: openaiProvider(), methods: ["api_key", "oauth"] },
    { provider: openrouterProvider(), methods: ["api_key", "oauth"] },
    { provider: githubCopilotProvider(), methods: ["oauth"] },
  ];
}

// Credentials resolve only from the server's own store, never from the server's environment variables.
const NO_AMBIENT_AUTH = { env: async () => undefined, fileExists: async () => false };

// The model providers the server offers, and the pi-ai `Models` collection bots use.
export class ProviderCatalog {
  readonly models: MutableModels;
  readonly #entries: ProviderEntry[];
  readonly #credentials: CredentialStore;
  readonly #selection: ModelSelectionStore;

  constructor(credentials: CredentialStore, selection: ModelSelectionStore, extra: readonly ProviderEntry[] = []) {
    this.#credentials = credentials;
    this.#selection = selection;
    this.#entries = [...firstProviders(), ...extra];
    this.models = createModels({ credentials, authContext: NO_AMBIENT_AUTH, identity: { attribution: null } });
    for (const entry of this.#entries) this.models.setProvider(entry.provider);
  }

  entry(providerId: string): ProviderEntry {
    const entry = this.#entries.find((candidate) => candidate.provider.id === providerId);
    if (entry === undefined) throw notFound(`Provider ${providerId}`);
    return entry;
  }

  async list(): Promise<ProviderView[]> {
    const stored = new Map((await this.#credentials.list()).map((info) => [info.providerId, info.type]));
    return this.#entries.map(({ provider, methods }) => ({
      id: provider.id,
      name: provider.name,
      methods: [...methods],
      oauthLabel: methods.includes("oauth") ? (provider.auth.oauth?.loginLabel ?? provider.auth.oauth?.name ?? "Sign in") : null,
      connected: stored.has(provider.id),
      connectedWith: stored.get(provider.id) ?? null,
    }));
  }

  async isConnected(providerId: string): Promise<boolean> {
    return (await this.#credentials.list()).some((info) => info.providerId === providerId);
  }

  // Chat models of every connected provider, each with the reasoning levels Pi's catalog says it supports and whether
  // the owner selected it.
  async connectedModels(): Promise<ModelInfo[]> {
    const connected = new Set((await this.#credentials.list()).map((info) => info.providerId));
    return this.#entries
      .filter(({ provider }) => connected.has(provider.id))
      .flatMap(({ provider }) => this.#providerModels(provider.id));
  }

  #providerModels(providerId: string): ModelInfo[] {
    const selected = this.#selection.selected(providerId);
    return this.models.getModels(providerId).map((model) => ({
      provider: model.provider,
      id: model.id,
      name: model.name,
      contextWindow: model.contextWindow,
      reasoning: model.reasoning,
      thinkingLevels: getSupportedThinkingLevels(model),
      selected: selected.has(model.id),
    }));
  }

  // Saves which of a provider's models the pickers list. Only a model the provider has can be selected.
  selectModels(providerId: string, change: ModelSelectionUpdate): void {
    this.entry(providerId);
    const unknown = change.select?.find((modelId) => !this.hasModel(providerId, modelId));
    if (unknown !== undefined) throw badRequest(`Unknown model ${providerId}/${unknown}`);
    this.#selection.update(providerId, change);
  }

  hasModel(providerId: string, modelId: string): boolean {
    return this.models.getModel(providerId, modelId) !== undefined;
  }

  async saveApiKey(providerId: string, key: string): Promise<void> {
    this.entry(providerId);
    await this.#credentials.modify(providerId, async () => ({ type: "api_key", key }));
  }

  async disconnect(providerId: string): Promise<void> {
    this.entry(providerId);
    await this.#credentials.delete(providerId);
  }
}
