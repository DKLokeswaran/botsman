import type { DeviceStorage } from "@botsman/client-core";

// The window's own storage. A browser that blocks it keeps nothing, and the app still works.
export const browserStorage: DeviceStorage = {
  get: async (key) => {
    try {
      return localStorage.getItem(key) ?? undefined;
    } catch {
      return undefined;
    }
  },
  set: async (key, value) => localStorage.setItem(key, value),
  remove: async (key) => localStorage.removeItem(key),
};
