import { describe, expect, it } from "vitest";
import { type DeviceStorage, loadThemeMode, type Tokens, saveThemeMode, savedServerIn, STORAGE_KEYS, themeModeNow, tokenStoreIn } from "../src/index.ts";

function memoryStorage(): DeviceStorage & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    get: async (key) => values.get(key),
    set: async (key, value) => void values.set(key, value),
    remove: async (key) => void values.delete(key),
  };
}

describe("device storage", () => {
  it("keeps the tokens as JSON under the tokens key, and clears them", async () => {
    const storage = memoryStorage();
    const tokens = tokenStoreIn(storage);
    const saved: Tokens = { accessToken: "a", refreshToken: "r", accessExpiresAt: 1, refreshExpiresAt: 2, sessionId: "s" };
    await tokens.save(saved);
    expect(JSON.parse(storage.values.get(STORAGE_KEYS.tokens)!)).toEqual(saved);
    expect(await tokens.load()).toEqual(saved);
    await tokens.clear();
    expect(await tokens.load()).toBeUndefined();
  });

  it("keeps the server address under the server key", async () => {
    const storage = memoryStorage();
    const server = savedServerIn(storage);
    expect(await server.load()).toBeUndefined();
    await server.save("https://bots.example.com");
    expect(storage.values.get(STORAGE_KEYS.server)).toBe("https://bots.example.com");
    await server.clear();
    expect(await server.load()).toBeUndefined();
  });

  it("reads an unknown, missing, or unreadable theme choice as System", async () => {
    const storage = memoryStorage();
    expect(await loadThemeMode(storage)).toBe("system");
    storage.values.set(STORAGE_KEYS.theme, "purple");
    expect(await loadThemeMode(storage)).toBe("system");
    await saveThemeMode(storage, "light");
    expect(await loadThemeMode(storage)).toBe("light");
    const broken: DeviceStorage = { get: () => Promise.reject(new Error("locked")), set: () => Promise.reject(new Error("locked")), remove: async () => undefined };
    expect(await loadThemeMode(broken)).toBe("system");
    await expect(saveThemeMode(broken, "dark")).resolves.toBeUndefined();
  });

  it("reads the theme choice at once only from a storage that can", () => {
    const storage = memoryStorage();
    storage.values.set(STORAGE_KEYS.theme, "dark");
    expect(themeModeNow(storage)).toBe("system");
    expect(themeModeNow({ ...storage, getNow: (key) => storage.values.get(key) })).toBe("dark");
    expect(themeModeNow({ ...storage, getNow: () => { throw new Error("locked"); } })).toBe("system");
  });
});
