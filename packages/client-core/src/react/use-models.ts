import type { FreeSpace } from "@botsman/protocol";
import { useEffect } from "react";
import type { ModelListState } from "../model-list.ts";
import { useBotsmanClient } from "./client-context.tsx";
import { useLoaded } from "./use-loaded.ts";
import { useStore } from "./use-server-state.ts";

const FOLDER_CHECK_DELAY_MS = 400;

// Models from every connected provider, from the copy the app keeps. A screen that opens after a failed load tries again.
export function useModels(): ModelListState {
  const { modelList } = useBotsmanClient();
  useEffect(() => modelList.retry(), [modelList]);
  return useStore(modelList.state);
}

// Free space for a folder the owner is typing, checked shortly after they stop. A failed check shows nothing.
export function useFreeSpace(path: string): FreeSpace | undefined {
  const client = useBotsmanClient();
  return useLoaded(() => client.freeSpace(path).catch(() => undefined), [client, path], FOLDER_CHECK_DELAY_MS).value;
}
