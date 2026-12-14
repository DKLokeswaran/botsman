import { type DeviceStorage, STORAGE_KEYS, tokenStoreIn } from "@botsman/pc-ui";
import { invoke } from "@tauri-apps/api/core";

// Windows Credential Manager, through the Rust side, which keeps one entry: the session's tokens. Any other key is a
// mistake, so it throws instead of overwriting the tokens.
const credentialStorage: DeviceStorage = {
  get: async (key) => {
    onlyTokens(key);
    return (await invoke<string | null>("load_tokens")) ?? undefined;
  },
  set: async (key, value) => {
    onlyTokens(key);
    await invoke("save_tokens", { tokens: value });
  },
  remove: async (key) => {
    onlyTokens(key);
    await invoke("clear_tokens");
  },
};

function onlyTokens(key: string): void {
  if (key !== STORAGE_KEYS.tokens) throw new Error(`Credential Manager keeps only the session tokens, not ${key}`);
}

// The session's tokens, kept in Windows Credential Manager.
export const tokenStore = tokenStoreIn(credentialStorage);
