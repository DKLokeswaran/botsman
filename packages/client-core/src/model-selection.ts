import type { ModelInfo, ModelRef, ModelSelectionUpdate } from "@botsman/protocol";
import { sameModel } from "./bot-settings.ts";

// The models the owner selected, which are the ones pickers list.
export function selectedModels(models: readonly ModelInfo[]): ModelInfo[] {
  return models.filter((model) => model.selected);
}

// What a picker says when it has nothing to list, from every connected model, or undefined when it has something or the
// models are still loading.
export function emptyPickerText(models: readonly ModelInfo[], loading: boolean): string | undefined {
  if (loading) return undefined;
  if (models.length === 0) return "Connect a model provider to choose a model.";
  if (selectedModels(models).length > 0) return undefined;
  return "No models selected. Open a provider's settings to select the models you want to use.";
}

// Why a chat can't run, and whether the way to fix it is on the Model providers screen.
export type ModelProblem = { text: string; opensProviders: boolean };

// Checks the chat's model against every connected model, or gives undefined when the chat can run. A model that isn't
// selected still runs.
export function modelProblem(models: readonly ModelInfo[], model: ModelRef | null): ModelProblem | undefined {
  if (models.length === 0) return { text: "Connect a model provider to start chatting.", opensProviders: true };
  const noneSelected = selectedModels(models).length === 0;
  if (model === null) return { text: noneSelected ? "Select the models you want to use." : "Choose a model for this chat.", opensProviders: noneSelected };
  if (models.some((candidate) => sameModel(candidate, model))) return undefined;
  const providerConnected = models.some((candidate) => candidate.provider === model.provider);
  if (providerConnected) return { text: `${model.modelId} is no longer available. Choose another model.`, opensProviders: noneSelected };
  return { text: `${model.modelId} isn't available. Connect its provider or choose another model.`, opensProviders: true };
}

// Choices the owner just made that the server hasn't confirmed yet, by model id.
export type PendingChoices = Readonly<Record<string, boolean>>;

// One provider's models with the owner's newest choices applied.
export function providerModels(models: readonly ModelInfo[], providerId: string, pending: PendingChoices): ModelInfo[] {
  return models.filter((model) => model.provider === providerId).map((model) => ({ ...model, selected: pending[model.id] ?? model.selected }));
}

// The choices the server's list doesn't show yet.
export function unconfirmedChoices(models: readonly ModelInfo[], providerId: string, pending: PendingChoices): PendingChoices {
  const confirmed = new Set(models.filter((model) => model.provider === providerId && model.selected === pending[model.id]).map((model) => model.id));
  return withoutChoices(pending, confirmed);
}

export function withoutChoices(pending: PendingChoices, ids: ReadonlySet<string>): PendingChoices {
  return Object.fromEntries(Object.entries(pending).filter(([id]) => !ids.has(id)));
}

// The models whose name or id holds every word searched for.
export function searchModels(models: readonly ModelInfo[], query: string): ModelInfo[] {
  const words = query.toLowerCase().split(/\s+/).filter((word) => word !== "");
  return models.filter((model) => words.every((word) => `${model.name} ${model.id}`.toLowerCase().includes(word)));
}

// The ids among these models that aren't already set the way the owner wants.
export function idsToChange(models: readonly ModelInfo[], selected: boolean): string[] {
  return models.filter((model) => model.selected !== selected).map((model) => model.id);
}

export function selectionUpdate(ids: string[], selected: boolean): ModelSelectionUpdate {
  return selected ? { select: ids } : { unselect: ids };
}

// How many of these models are selected, such as "3 of 44 selected".
export function selectionCount(models: readonly ModelInfo[]): string {
  return `${selectedModels(models).length} of ${models.length} selected`;
}
