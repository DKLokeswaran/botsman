import { describe, expect, it } from "vitest";
import type { LiveState, LiveTool } from "@botsman/protocol";
import { diffLive, diffText, isEmptyPatch } from "../../src/events/live-diff.ts";

const idle: LiveState = { running: false, streamingText: "", streamingThinking: "", tools: [], queued: [], compacting: false, failure: null };
const tool = (callId: string, fields: Partial<LiveTool> = {}): LiveTool => ({ callId, name: "bash", status: "pending", output: "", awaitingApproval: null, ...fields });

// Applying each patch is checked against client-core in tests/integration/patches/live-diff.test.ts.
describe("live diff", () => {
  it("handle a short overlap", () => {
    expect(diffText("abcdef", "defgh")).toMatchObject({ drop: 3, append: "gh" });
  });

  it("give an empty patch for identical states", () => {
    const state = { ...idle, running: true, streamingText: "x", tools: [tool("c1")] };
    expect(isEmptyPatch(diffLive(state, structuredClone(state)))).toBe(true);
  });
});
