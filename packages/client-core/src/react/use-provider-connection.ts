import type { LoginStep, Provider, ProviderLogin } from "@botsman/protocol";
import { useState } from "react";
import { connectMethods, loginLine, loginView, providerRow } from "../providers.ts";
import { useBotsmanClient } from "./client-context.tsx";
import { useAction } from "./use-action.ts";
import { useModels } from "./use-models.ts";
import { useLogin, useProviders } from "./use-providers.ts";

// The provider list, one row each. Undefined until it loads.
export function useProviderList() {
  const { providers, error } = useProviders();
  const { models, loading } = useModels();
  return { rows: providers?.map((provider) => providerRow(provider, loading ? undefined : models)), error };
}

// A provider's Connect form: the chosen way to connect, and the others, if there are any.
export function useConnectForm(provider: Provider) {
  const [method, setMethod] = useState(provider.methods[0]!);
  return { method, setMethod, methods: connectMethods(provider) };
}

// Connecting with an API key. `onDone` runs once the key is saved.
export function useApiKeyForm(provider: Provider, onDone: () => void) {
  const client = useBotsmanClient();
  const [key, setKey] = useState("");
  const save = useAction(async () => {
    await client.saveApiKey(provider.id, key);
    onDone();
  });
  const ready = key.trim() !== "" && !save.busy;
  return { label: `${provider.name} API key`, key, setKey, ready, error: save.error, submit: () => void (ready && save.run()) };
}

// Connecting with a browser sign-in the server runs. The sign-in is undefined until it starts, and `restart` drops one
// that ended.
export function useProviderSignIn(provider: Provider) {
  const client = useBotsmanClient();
  const [loginId, setLoginId] = useState<string>();
  const login = useLogin(loginId);
  const start = useAction(async () => setLoginId((await client.startLogin(provider.id)).id));
  return { login, start, restart: () => setLoginId(undefined) };
}

// A started sign-in's steps, the line that says how it is going or how it ended, and cancelling it while it runs.
export function useLoginSteps(login: ProviderLogin) {
  const client = useBotsmanClient();
  const view = loginView(login);
  const { link, code, prompt } = view;
  const cancel = view.outcome === "running" ? () => void client.cancelLogin(login.id) : undefined;
  return { link, linkText: link?.instructions ?? "Open this address and sign in.", code, prompt, line: loginLine(view), cancel };
}

// Answering the question a sign-in waits on. A choice starts on its first option.
export function useLoginPrompt(loginId: string, prompt: Extract<LoginStep, { type: "prompt" }>) {
  const client = useBotsmanClient();
  const [value, setValue] = useState(prompt.options[0]?.id ?? "");
  const answer = useAction(() => client.answerLogin(loginId, prompt.promptId, value));
  return { value, setValue, answer };
}
