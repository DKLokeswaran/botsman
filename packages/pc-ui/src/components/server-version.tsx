import { type AppController, serverUpdate, serverUpdateSteps, serverVersionLine, type Health } from "@botsman/client-core";
import { useCopied, useStore } from "@botsman/client-core/react";
import { Button } from "./ui/button.tsx";

// The connected server's version, or, when a newer release exists, both versions and how to update.
export function ServerVersion({ app }: { app: AppController }) {
  const health = useStore(app.serverHealth);
  if (health === undefined) return null;
  if (serverUpdate(health) !== undefined) return <ServerUpdateSteps health={health} />;
  return <p className="rounded-md border border-border px-3 py-2.5 text-sm">{serverVersionLine(health)}</p>;
}

// The command that updates the server, with a button to copy it. The owner runs it on the server itself.
export function ServerUpdateSteps({ health }: { health: Health | undefined }) {
  const steps = serverUpdateSteps(health);
  const { label, copy } = useCopied((text) => navigator.clipboard.writeText(text));
  return (
    <div role="status" className="flex flex-col gap-2 rounded-md border border-primary p-3 text-sm">
      {steps.release === undefined ? null : (
        <div className="flex flex-col gap-1">
          <p className="font-semibold">{steps.release.title}</p>
          <p className="flex flex-wrap gap-x-4">
            <span className="text-muted-foreground">{steps.release.installed}</span>
            <span>{steps.release.latest}</span>
          </p>
        </div>
      )}
      <p>{steps.text}</p>
      <code className="break-all rounded-md bg-muted px-2 py-1 font-mono">{steps.command}</code>
      <Button className="self-end" onClick={() => void copy(steps.command)}>
        {label}
      </Button>
    </div>
  );
}
