import type { ModelInfo } from "@botsman/protocol";
import { describe, expect, it } from "vitest";
import { emptyPickerText, idsToChange, modelProblem, providerModels, searchModels, selectedModels, selectionCount, selectionUpdate, unconfirmedChoices, withoutChoices } from "../src/index.ts";

const model = (provider: string, id: string, selected = false, name = id): ModelInfo => ({ provider, id, name, contextWindow: 1000, reasoning: false, selected });

describe("pickers", () => {
  it("list only selected models, and say what to do when there are none", () => {
    expect(selectedModels([model("a", "m1", true), model("a", "m2")]).map(({ id }) => id)).toEqual(["m1"]);
    expect(emptyPickerText([], false)).toMatch(/Connect a model provider/);
    expect(emptyPickerText([model("a", "m1")], false)).toMatch(/No models selected/);
    expect(emptyPickerText([model("a", "m1", true)], false)).toBeUndefined();
    expect(emptyPickerText([], true)).toBeUndefined();
  });
});

describe("why a chat can't run", () => {
  const chosen = { provider: "a", modelId: "m1" };

  it("asks for a provider, then for selected models, then for a model", () => {
    expect(modelProblem([], null)).toEqual({ text: "Connect a model provider to start chatting.", opensProviders: true });
    expect(modelProblem([model("a", "m1")], null)).toEqual({ text: "Select the models you want to use.", opensProviders: true });
    expect(modelProblem([model("a", "m1", true)], null)).toEqual({ text: "Choose a model for this chat.", opensProviders: false });
  });

  it("lets a model that isn't selected run", () => {
    expect(modelProblem([model("a", "m1")], chosen)).toBeUndefined();
  });

  it("tells a model that is gone from one whose provider isn't connected", () => {
    expect(modelProblem([model("a", "m2", true)], chosen)).toEqual({ text: "m1 is no longer available. Choose another model.", opensProviders: false });
    expect(modelProblem([model("a", "m2")], chosen)?.opensProviders).toBe(true);
    expect(modelProblem([model("b", "m1", true)], chosen)).toEqual({ text: "m1 isn't available. Connect its provider or choose another model.", opensProviders: true });
  });
});

describe("choosing a provider's models", () => {
  const models = [model("a", "claude-5", true, "Claude 5"), model("a", "gpt-6", false, "GPT-6"), model("b", "claude-5", false, "Claude 5")];

  it("shows a choice at once, and drops it once the server agrees", () => {
    const pending = { "gpt-6": true, "claude-5": false };
    expect(providerModels(models, "a", pending).map(({ id, selected }) => [id, selected])).toEqual([["claude-5", false], ["gpt-6", true]]);
    expect(unconfirmedChoices(models, "a", pending)).toEqual(pending);
    expect(unconfirmedChoices([model("a", "claude-5", true), model("a", "gpt-6", true)], "a", pending)).toEqual({ "claude-5": false });
    expect(withoutChoices(pending, new Set(["gpt-6"]))).toEqual({ "claude-5": false });
  });

  it("finds models by every word of the name or id", () => {
    expect(searchModels(models, " CLAUDE 5 ").map(({ provider }) => provider)).toEqual(["a", "b"]);
    expect(searchModels(models, "claude gpt")).toEqual([]);
    expect(searchModels(models, "")).toEqual(models);
  });

  it("sends only the models a choice changes", () => {
    const own = providerModels(models, "a", {});
    expect(idsToChange(own, true)).toEqual(["gpt-6"]);
    expect(selectionUpdate(["gpt-6"], true)).toEqual({ select: ["gpt-6"] });
    expect(selectionUpdate(["claude-5"], false)).toEqual({ unselect: ["claude-5"] });
    expect(selectionCount(own)).toBe("1 of 2 selected");
  });
});
