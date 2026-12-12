import type { DeviceStorage } from "@botsman/client-core";

function readNow(key: string): string | undefined {
  try {
    return localStorage.getItem(key) ?? undefined;
  } catch {
    return undefined;
  }
}

// The window's own storage. A browser that blocks it keeps nothing, and the app still works.
export const browserStorage: DeviceStorage = {
  get: async (key) => readNow(key),
  getNow: readNow,
  set: async (key, value) => localStorage.setItem(key, value),
  remove: async (key) => localStorage.removeItem(key),
};
