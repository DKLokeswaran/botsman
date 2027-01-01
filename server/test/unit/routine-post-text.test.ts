import { describe, expect, it } from "vitest";
import { postText } from "../../src/engine/routine-post-text.ts";

const post = { runId: "run1", routineId: "routine1", name: "Brief", text: "All good", failed: false, tookMs: 1, usage: null };

describe("the text of a routine's post for the bot", () => {
  it("gives a result whole", () => {
    expect(postText({ ...post, text: "x".repeat(2_000) })).toBe(`Result of your routine "Brief":\n\n${"x".repeat(2_000)}`);
  });

  it("gives a short error whole, with the run's ids", () => {
    expect(postText({ ...post, text: "429 rate limit", failed: true })).toBe('Your routine "Brief" failed (routine_id routine1, run_id run1):\n\n429 rate limit');
  });

  it("cuts a long error, and says how to read all of it", () => {
    const text = postText({ ...post, text: "x".repeat(2_000), failed: true });
    expect(text).toContain(`${"x".repeat(499)}…`);
    expect(text).not.toContain("x".repeat(500));
    expect(text).toContain("runs action");
  });
});
