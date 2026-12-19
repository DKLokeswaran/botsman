import { type AppController, serverUpdate, serverUpdateSteps, serverVersionLine, type Health } from "@botsman/client-core";
import { useCopied, useStore } from "@botsman/client-core/react";
import { Button } from "./ui/button.tsx";

// The connected server's version, and how to update it when a newer release exists.
export function ServerVersion({ app }: { app: AppController }) {
  const health = useStore(app.serverHealth);
  if (health === undefined) return null;
  return (
    <div className="flex flex-col gap-2">
      <p className="rounded-md border border-border px-3 py-2.5 text-sm">{serverVersionLine(health)}</p>
      {serverUpdate(health) === undefined ? null : <ServerUpdateSteps health={health} />}
    </div>
  );
}

// The command that updates the server, with a button to copy it. The owner runs it on the server itself.
export function ServerUpdateSteps({ health }: { health: Health | undefined }) {
  const steps = serverUpdateSteps(health);
  const { label, copy } = useCopied((text) => navigator.clipboard.writeText(text));
  return (
    <div role="status" className="flex flex-col gap-2 rounded-md border border-primary p-3 text-sm">
      <p>{steps.text}</p>
      <code className="break-all rounded-md bg-muted px-2 py-1 font-mono">{steps.command}</code>
      <Button className="self-end" onClick={() => void copy(steps.command)}>
        {label}
      </Button>
    </div>
  );
}
