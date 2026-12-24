import { type AppEnvironment, type DeviceStorage, savedServerIn, savedTrackIn, tokenStoreIn } from "@botsman/client-core";
import * as SecureStore from "expo-secure-store";
import { BotsmanAlerts } from "../modules/botsman-alerts";
import { APP_NAME } from "./app-name";
import { backgroundAlerts } from "./background-alerts";
import { localCache } from "./local-cache";
import { updater } from "./updater";

// Everything the app keeps is encrypted with a key from the Android Keystore.
export const secureStorage: DeviceStorage = {
  get: async (key) => (await SecureStore.getItemAsync(key)) ?? undefined,
  getNow: (key) => SecureStore.getItem(key) ?? undefined,
  set: (key, value) => SecureStore.setItemAsync(key, value),
  remove: (key) => SecureStore.deleteItemAsync(key),
};

// What the Android app gives the shared logic: React Native's network calls and the phone's own storage.
export const environment: AppEnvironment = {
  appName: APP_NAME,
  fetch: (url, init) => fetch(url, init),
  createSocket: (url) => new WebSocket(url),
  deviceName: BotsmanAlerts.deviceSummary(),
  tokenStore: tokenStoreIn(secureStorage),
  savedServer: savedServerIn(secureStorage),
  updater,
  savedTrack: savedTrackIn(secureStorage),
  backgroundAlerts,
  cache: localCache,
};
