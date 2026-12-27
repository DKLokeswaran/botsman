import type { ModelInfo } from "@botsman/protocol";
import { useEffect, useState } from "react";
import { idsToChange, type PendingChoices, providerModels, searchModels, selectionCount, selectionUpdate, unconfirmedChoices, withoutChoices } from "../model-selection.ts";
import { providerStatus } from "../providers.ts";
import { useBotsmanClient } from "./client-context.tsx";
import { useAction } from "./use-action.ts";
import { useModels } from "./use-models.ts";
import { useProviders } from "./use-providers.ts";

// One provider's screen: its connect form while it isn't connected, then its connection and models. `provider` is
// undefined until it loads, and `problem` says why there is none. `onRemoved` runs once the owner removed it.
export function useProviderSettings(providerId: string, onRemoved: () => void) {
  const client = useBotsmanClient();
  const { providers, error } = useProviders();
  const [replacing, setReplacing] = useState(false);
  const provider = providers?.find((candidate) => candidate.id === providerId);
  const remove = useAction(async () => {
    await client.disconnectProvider(providerId);
    onRemoved();
  });
  const unknown = providers !== undefined && provider === undefined ? "This provider doesn't exist." : undefined;
  return {
    provider,
    title: provider?.name ?? "Model provider",
    problem: error ?? unknown,
    status: provider === undefined ? "" : providerStatus(provider.connected, provider.connectedWith),
    replacing,
    replaceLabel: replacing ? "Close" : "Replace",
    toggleReplacing: () => setReplacing(!replacing),
    remove,
  };
}

// The models of one connected provider: searching them, and choosing the ones pickers list. A choice shows at once and
// goes back if the server refuses it. Selecting or clearing all acts on the models the search shows.
export function useModelSelection(providerId: string) {
  const client = useBotsmanClient();
  const { models, loading, error } = useModels();
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState<PendingChoices>({});
  useEffect(() => setPending((current) => unconfirmedChoices(models, providerId, current)), [models, providerId]);

  const save = useAction(async (ids: string[], selected: boolean) => {
    setPending((current) => ({ ...current, ...Object.fromEntries(ids.map((id) => [id, selected])) }));
    await client.selectModels(providerId, selectionUpdate(ids, selected)).catch((caught: unknown) => {
      setPending((current) => withoutChoices(current, new Set(ids)));
      throw caught;
    });
  });
  const all = providerModels(models, providerId, pending);
  const shown = searchModels(all, query);
  const setShown = (selected: boolean) => {
    const ids = idsToChange(shown, selected);
    if (ids.length > 0) void save.run(ids, selected);
  };
  return {
    query,
    setQuery,
    models: shown,
    count: selectionCount(all),
    emptyText: loading ? "Loading…" : "No models match.",
    toggle: (model: ModelInfo) => void save.run([model.id], !model.selected),
    selectShown: () => setShown(true),
    clearShown: () => setShown(false),
    error: error ?? save.error,
  };
}
