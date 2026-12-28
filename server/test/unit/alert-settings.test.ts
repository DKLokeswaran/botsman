import { describe, expect, it } from "vitest";
import { openDatabase, writeSetting } from "../../src/store/database.ts";
import { AlertSettingsStore } from "../../src/store/alert-settings.ts";

function storeWith(saved: Record<string, boolean>): AlertSettingsStore {
  const db = openDatabase(":memory:");
  writeSetting(db, "alert_settings", JSON.stringify(saved));
  return new AlertSettingsStore(db);
}

describe("alert settings", () => {
  it("starts every type on", () => {
    expect(Object.values(new AlertSettingsStore(openDatabase(":memory:")).get()).every(Boolean)).toBe(true);
  });

  it("keeps routine failures off for an owner who turned failures off before they had their own switch", () => {
    expect(storeWith({ approval: true, failure: false }).get()).toMatchObject({ failure: false, routine_failure: false });
  });

  it("keeps the routine failures choice it started with once any setting is saved", () => {
    const store = storeWith({ failure: false });
    store.update({ approval: false });
    expect(store.update({ failure: true })).toMatchObject({ failure: true, routine_failure: false });
  });

  it("keeps routine failures' own choice once they have one", () => {
    expect(storeWith({ failure: false, routine_failure: true }).wants("routine_failure")).toBe(true);
  });

  it("drops the choice for a type that no longer exists", () => {
    expect(storeWith({ routine_created: false }).get()).not.toHaveProperty("routine_created");
  });
});
