import { describe, expect, it } from "vitest";
import { isInside } from "../../src/paths.ts";

describe("isInside", () => {
  it("counts the folder itself and anything below it", () => {
    expect(isInside("/srv/bot", "/srv/bot")).toBe(true);
    expect(isInside("/srv/bot/notes/a.md", "/srv/bot")).toBe(true);
  });

  it("counts a name that only starts with two dots as inside", () => {
    expect(isInside("/srv/bot/..cache", "/srv/bot")).toBe(true);
    expect(isInside("/srv/bot/..cache/file", "/srv/bot")).toBe(true);
  });

  it("counts a parent, a sibling, and a folder that shares a prefix as outside", () => {
    expect(isInside("/srv", "/srv/bot")).toBe(false);
    expect(isInside("/srv/other", "/srv/bot")).toBe(false);
    expect(isInside("/srv/bot-two", "/srv/bot")).toBe(false);
  });
});
