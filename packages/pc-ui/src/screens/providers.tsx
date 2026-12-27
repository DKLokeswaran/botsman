import type { Provider } from "@botsman/client-core";
import { useApiKeyForm, useConnectForm, useLoginPrompt, useLoginSteps, useModelSelection, useProviderList, useProviderSettings, useProviderSignIn } from "@botsman/client-core/react";
import type { ReactNode } from "react";
import { ErrorText, Page, Segmented, ToggleRow } from "../components/page.tsx";
import { Button } from "../components/ui/button.tsx";
import { Field } from "../components/ui/field.tsx";
import { OutsideLink } from "../open-link.tsx";
import { providerHref } from "../use-route.ts";

// Every model provider with its status, each opening its own screen.
export function ProvidersScreen() {
  return (
    <Page title="Model providers" back="#/">
      <p className="text-sm text-muted-foreground">Keys and sign-ins are stored on the server, sealed, and can't be viewed again.</p>
      <ProviderList onOpen={(providerId) => (window.location.hash = providerHref(providerId))} />
    </Page>
  );
}

// Every provider, with a button that opens its settings. Also used in first-run setup.
export function ProviderList({ onOpen }: { onOpen: (providerId: string) => void }) {
  const { rows, error } = useProviderList();
  return (
    <>
      <ErrorText>{error}</ErrorText>
      {rows === undefined && error === undefined ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
      {rows?.map((row) => (
        <div key={row.id} className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2.5">
          <span>
            <span className="block text-sm font-semibold">{row.name}</span>
            <span className={`block text-xs ${row.connected ? "text-primary" : "text-muted-foreground"}`}>{row.status}</span>
          </span>
          <Button variant={row.connected ? "ghost" : "primary"} aria-label={`${row.openLabel}: ${row.name}`} onClick={() => onOpen(row.id)}>
            {row.openLabel}
          </Button>
        </div>
      ))}
    </>
  );
}

// One provider's page, opened from the list.
export function ProviderScreen({ providerId }: { providerId: string }) {
  return (
    <ProviderSettings providerId={providerId} onRemoved={() => (window.location.hash = "#/providers")}>
      {(title, content) => (
        <Page title={title} back="#/providers">
          {content}
        </Page>
      )}
    </ProviderSettings>
  );
}

// Everything about one provider: its connect form, and once it is connected, its connection and its models. `children`
// draws the page around it, so first-run setup can use its own.
export function ProviderSettings({ providerId, onRemoved, children }: { providerId: string; onRemoved: () => void; children: (title: string, content: ReactNode) => ReactNode }) {
  const settings = useProviderSettings(providerId, onRemoved);
  return children(settings.title, <ProviderContent settings={settings} />);
}

type Settings = ReturnType<typeof useProviderSettings>;

function ProviderContent({ settings }: { settings: Settings }) {
  const { provider, problem } = settings;
  if (problem !== undefined) return <ErrorText>{problem}</ErrorText>;
  if (provider === undefined) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (!provider.connected) return <ConnectForm provider={provider} onDone={() => undefined} />;
  return (
    <>
      <Connection provider={provider} settings={settings} />
      <ModelSelection provider={provider} />
    </>
  );
}

// How the provider is connected, with a way to replace its key or sign-in and to remove it.
function Connection({ provider, settings }: { provider: Provider; settings: Settings }) {
  const { status, replacing, replaceLabel, toggleReplacing, remove } = settings;
  return (
    <>
      <h2 className="font-display text-sm font-bold uppercase">Connection</h2>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-primary">{status}</span>
        <span className="flex gap-2">
          <Button onClick={toggleReplacing}>{replaceLabel}</Button>
          <Button variant="danger" disabled={remove.busy} onClick={() => void remove.run()}>
            Remove
          </Button>
        </span>
      </div>
      <ErrorText>{remove.error}</ErrorText>
      {replacing ? <ConnectForm provider={provider} onDone={toggleReplacing} /> : null}
    </>
  );
}

// Whether new models are selected, and the provider's models, with a checkbox for the ones pickers list.
function ModelSelection({ provider }: { provider: Provider }) {
  const { query, setQuery, models, count, emptyText, toggle, selectShown, clearShown, selectNew, setSelectNew, error } = useModelSelection(provider);
  return (
    <>
      <h2 className="font-display text-sm font-bold uppercase">Models</h2>
      <p className="text-sm text-muted-foreground">Model pickers show only the models you select.</p>
      <ToggleRow title="Select new models automatically" detail="Applies to models this provider adds from now on" on={selectNew} onChange={setSelectNew} />
      <Field label="Search" type="search" placeholder="Search by name" value={query} onChange={(event) => setQuery(event.target.value)} />
      <div className="flex items-center gap-2">
        <span className="flex-1 text-sm text-muted-foreground">{count}</span>
        <Button variant="text" onClick={selectShown}>
          Select all
        </Button>
        <Button variant="text" onClick={clearShown}>
          Clear
        </Button>
      </div>
      <ErrorText>{error}</ErrorText>
      {models.length === 0 ? <p className="text-sm text-muted-foreground">{emptyText}</p> : null}
      <div className="flex flex-col">
        {models.map((model) => (
          <label key={model.id} className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-sm hover:bg-accent">
            <input type="checkbox" className="size-4 shrink-0 accent-[var(--color-primary)]" checked={model.selected} onChange={() => toggle(model)} />
            {model.name}
          </label>
        ))}
      </div>
    </>
  );
}

function ConnectForm({ provider, onDone }: { provider: Provider; onDone: () => void }) {
  const { method, setMethod, methods } = useConnectForm(provider);
  return (
    <div className="flex flex-col gap-3">
      {methods === undefined ? null : <Segmented label="How to connect" options={methods} value={method} onChange={setMethod} />}
      {method === "api_key" ? <ApiKeyForm provider={provider} onDone={onDone} /> : <SignIn provider={provider} />}
    </div>
  );
}

function ApiKeyForm({ provider, onDone }: { provider: Provider; onDone: () => void }) {
  const form = useApiKeyForm(provider, onDone);
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        form.submit();
      }}
    >
      <Field label={form.label} type="password" autoComplete="off" value={form.key} onChange={(event) => form.setKey(event.target.value)} />
      <ErrorText>{form.error}</ErrorText>
      <Button type="submit" variant="primary" className="self-start" disabled={!form.ready}>
        Save key
      </Button>
    </form>
  );
}

// A browser sign-in the server runs: open the address, enter any code there, and answer what the provider asks.
function SignIn({ provider }: { provider: Provider }) {
  const { login, start, restart } = useProviderSignIn(provider);
  if (login === undefined)
    return (
      <div className="flex flex-col gap-2">
        <ErrorText>{start.error}</ErrorText>
        <Button variant="primary" className="self-start" disabled={start.busy} onClick={() => void start.run()}>
          Start sign-in
        </Button>
      </div>
    );
  return <LoginSteps login={login} onRestart={restart} />;
}

type Login = NonNullable<ReturnType<typeof useProviderSignIn>["login"]>;
type SignInSteps = ReturnType<typeof useLoginSteps>;

// The running sign-in: the address to open, any code to enter, the provider's question, and how it ended.
function LoginSteps({ login, onRestart }: { login: Login; onRestart: () => void }) {
  const { link, linkText, code, prompt, line, cancel } = useLoginSteps(login);
  return (
    <div className="flex flex-col gap-3 text-sm">
      {link === undefined ? null : (
        <div className="flex flex-col gap-1.5">
          <p>{linkText}</p>
          <OutsideLink href={link.url} className="break-all text-primary underline">
            {link.url}
          </OutsideLink>
        </div>
      )}
      {code === undefined ? null : (
        <p>
          Enter <span className="font-mono text-base font-bold">{code.userCode}</span> at{" "}
          <OutsideLink href={code.verificationUri} className="text-primary underline">
            {code.verificationUri}
          </OutsideLink>
        </p>
      )}
      {prompt === undefined ? null : <LoginPrompt key={prompt.promptId} loginId={login.id} prompt={prompt} />}
      <LoginOutcome line={line} cancel={cancel} onRestart={onRestart} />
    </div>
  );
}

const LINE_TONES = { muted: "text-muted-foreground", good: "text-primary", bad: "text-destructive" };

// Progress while the sign-in runs, how it ended, and a way to cancel it or start again.
function LoginOutcome({ line, cancel, onRestart }: Pick<SignInSteps, "line" | "cancel"> & { onRestart: () => void }) {
  return (
    <>
      {line === undefined ? null : <p className={LINE_TONES[line.tone]}>{line.text}</p>}
      {cancel === undefined ? (
        <Button variant="text" className="self-start" onClick={onRestart}>
          Start again
        </Button>
      ) : (
        <Button variant="text" className="self-start" onClick={cancel}>
          Cancel sign-in
        </Button>
      )}
    </>
  );
}

function LoginPrompt({ loginId, prompt }: { loginId: string; prompt: NonNullable<SignInSteps["prompt"]> }) {
  const { value, setValue, answer } = useLoginPrompt(loginId, prompt);
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void answer.run();
      }}
    >
      {prompt.kind === "select" ? (
        <label className="flex flex-col gap-1.5">
          <span className="font-medium">{prompt.message}</span>
          <select className="rounded-md border border-input bg-background px-3 py-2" value={value} onChange={(event) => setValue(event.target.value)}>
            {prompt.options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <Field label={prompt.message} type={prompt.kind === "secret" ? "password" : "text"} placeholder={prompt.placeholder ?? undefined} autoComplete="off" value={value} onChange={(event) => setValue(event.target.value)} />
      )}
      <ErrorText>{answer.error}</ErrorText>
      <Button type="submit" variant="primary" className="self-start" disabled={answer.busy}>
        Continue
      </Button>
    </form>
  );
}
