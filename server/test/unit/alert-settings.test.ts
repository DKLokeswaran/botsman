import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AlertSettingsStore } from "../../src/store/alert-settings.ts";
import { type Database, openDatabase } from "../../src/store/database.ts";

describe("alert settings", () => {
  let db: Database;
  let now: number;
  let settings: AlertSettingsStore;

  beforeEach(() => {
    db = openDatabase(":memory:");
    now = 1_000;
    settings = new AlertSettingsStore(db, () => now);
  });
  afterEach(() => db.close());

  it("counts a kind never turned off as on from the start", () => {
    expect(settings.onSince("approval")).toBe(0);
  });

  it("knows when a kind was last turned on, and that it is off meanwhile", () => {
    settings.update({ approval: false });
    expect(settings.onSince("approval")).toBeUndefined();
    now = 2_000;
    settings.update({ approval: true });
    now = 3_000;
    settings.update({ approval: true, failure: false });
    expect(settings.onSince("approval")).toBe(2_000);
    expect(settings.onSince("failure")).toBeUndefined();
  });
});
