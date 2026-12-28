import type { ProviderLogin } from "@botsman/protocol";
import { describe, expect, it } from "vitest";
import { connectMethods, effortChoices, loginLine, loginView, providerRow, shownEffort } from "../src/index.ts";

const login = (change: Partial<ProviderLogin>): ProviderLogin => ({ id: "l1", providerId: "p", status: "running", steps: [], pendingPrompt: null, error: null, ...change });

describe("sign-in view", () => {
  it("shows the newest address, the waiting question, and the latest progress", () => {
    const view = loginView(
      login({
        steps: [
          { type: "auth_url", url: "https://old.example", instructions: null },
          { type: "auth_url", url: "https://new.example", instructions: "Sign in, then paste the code." },
          { type: "prompt", promptId: "q1", kind: "manual_code", message: "Paste the code", placeholder: null, options: [] },
          { type: "progress", message: "Waiting for the browser" },
        ],
        pendingPrompt: "q1",
      }),
    );
    expect(view.link).toEqual({ url: "https://new.example", instructions: "Sign in, then paste the code." });
    expect(view.prompt?.promptId).toBe("q1");
    expect(view.progress).toBe("Waiting for the browser");
    expect(view.outcome).toBe("running");
  });

  it("hides an answered question and reports how it ended", () => {
    const view = loginView(login({ status: "succeeded", steps: [{ type: "prompt", promptId: "q1", kind: "text", message: "Name", placeholder: null, options: [] }] }));
    expect(view.prompt).toBeUndefined();
    expect(view.outcome).toBe("connected");
  });
});

describe("reasoning levels", () => {
  const models = [{ provider: "a", id: "m1", name: "M1", contextWindow: 1000, reasoning: false, selected: true }];

  it("offers only Off for a model without reasoning", () => {
    expect(effortChoices(models[0])).toEqual(["off"]);
  });

  it("offers the levels the server lists, and marks the level a chat really runs at", () => {
    const model = { provider: "a", id: "m2", name: "M2", contextWindow: 1000, reasoning: true, selected: true, thinkingLevels: ["off", "low", "high"] as ("off" | "low" | "high")[] };
    expect(effortChoices(model)).toEqual(["off", "low", "high"]);
    expect(shownEffort(model, "medium")).toBe("high");
    expect(shownEffort(model, "max")).toBe("high");
    expect(shownEffort(model, "low")).toBe("low");
  });
});

describe("provider connection", () => {
  it("says how a sign-in is going and how it ended", () => {
    const line = (change: Partial<ProviderLogin>) => loginLine(loginView(login(change)));
    expect(line({})).toBeUndefined();
    expect(line({ steps: [{ type: "progress", message: "Waiting" }] })).toEqual({ tone: "muted", text: "Waiting" });
    expect(line({ status: "succeeded" })).toEqual({ tone: "good", text: "Connected." });
    expect(line({ status: "cancelled" })).toEqual({ tone: "bad", text: "The sign-in stopped." });
    expect(line({ status: "failed", error: "Denied" })).toEqual({ tone: "bad", text: "Denied" });
  });

  it("shows a connected provider's row with its selected models, and Settings in place of Connect", () => {
    const provider = { id: "a", name: "A", methods: ["api_key" as const], oauthLabel: null, connected: true, connectedWith: "api_key" as const, selectNewModels: false };
    const model = (providerId: string, id: string, selected: boolean) => ({ provider: providerId, id, name: id, contextWindow: 1, reasoning: false, selected });
    const models = [model("a", "m1", true), model("a", "m2", false), model("b", "m1", true)];
    expect(providerRow(provider, models)).toMatchObject({ status: "Connected with an API key · 1 selected", openLabel: "Settings" });
    expect(providerRow(provider, undefined).status).toBe("Connected with an API key");
    expect(providerRow({ ...provider, connected: false, connectedWith: null }, models)).toMatchObject({ status: "Not connected", openLabel: "Connect" });
  });

  it("offers a switch only between two ways to connect", () => {
    expect(connectMethods({ methods: ["api_key"], oauthLabel: null })).toBeUndefined();
    expect(connectMethods({ methods: ["api_key", "oauth"], oauthLabel: null })).toEqual([{ value: "api_key", label: "API key" }, { value: "oauth", label: "Sign in" }]);
  });
});
