import { expect, it, vi } from "vitest";
import type { ModelInfo } from "@botsman/protocol";
import { ModelListCache } from "../src/model-list.ts";

const model = (id: string): ModelInfo => ({ provider: "script", id, name: id, contextWindow: 1000, reasoning: false, thinkingLevels: ["off"], selected: true });

// A list whose loads the test answers itself, in any order.
function answeredByHand() {
  const answers: { resolve: (models: ModelInfo[]) => void; reject: (error: Error) => void }[] = [];
  const list = new ModelListCache(() => new Promise((resolve, reject) => answers.push({ resolve, reject })));
  return { list, answers };
}

it("shows loading only until the first load ends", async () => {
  const { list, answers } = answeredByHand();
  expect(list.state.get().loading).toBe(true);
  const first = list.refresh();
  answers[0]!.resolve([model("a")]);
  await first;
  expect(list.state.get()).toEqual({ models: [model("a")], loading: false, error: undefined });
  void list.refresh();
  expect(list.state.get()).toEqual({ models: [model("a")], loading: false, error: undefined });
});

it("ignores an older answer that arrives after a newer one", async () => {
  const { list, answers } = answeredByHand();
  const refreshes = [list.refresh(), list.refresh()];
  answers[1]!.resolve([model("new")]);
  answers[0]!.resolve([model("old")]);
  await Promise.all(refreshes);
  expect(list.state.get().models).toEqual([model("new")]);
});

it("keeps the models when a refresh fails, and retries only after a failure", async () => {
  const load = vi.fn().mockResolvedValueOnce([model("a")]).mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce([model("b")]);
  const list = new ModelListCache(load);
  await list.refresh();
  list.retry();
  expect(load).toHaveBeenCalledTimes(1);
  await list.refresh();
  expect(list.state.get()).toEqual({ models: [model("a")], loading: false, error: "offline" });
  list.retry();
  await vi.waitFor(() => expect(list.state.get()).toEqual({ models: [model("b")], loading: false, error: undefined }));
});

it("forgets the list and a load on its way when cleared", async () => {
  const { list, answers } = answeredByHand();
  const refresh = list.refresh();
  list.clear();
  answers[0]!.resolve([model("a")]);
  await refresh;
  expect(list.state.get()).toEqual({ models: [], loading: true, error: undefined });
});
