import type { AppController } from "@botsman/client-core";
import { useAppName, useProviderStep } from "@botsman/client-core/react";
import { type ReactNode, useState } from "react";
import { ErrorText } from "../components/page.tsx";
import { Button } from "../components/ui/button.tsx";
import { ProviderList, ProviderSettings } from "./providers.tsx";

// First run, after setup: connect the model provider bots need to run and select its models. It can be skipped and
// done later in Settings.
export function AddProviderScreen({ app }: { app: AppController }) {
  const [openId, setOpenId] = useState<string>();
  const step = useProviderStep(app);
  const back = () => setOpenId(undefined);
  if (openId !== undefined)
    return (
      <ProviderSettings providerId={openId} onRemoved={back}>
        {(title, content) => (
          <StepPage title={title}>
            <Button variant="text" className="self-start" onClick={back}>
              ‹ Model providers
            </Button>
            {content}
          </StepPage>
        )}
      </ProviderSettings>
    );
  return (
    <StepPage title="Add a model provider">
      <p className="text-sm text-muted-foreground">Bots need one provider to run. Connect it, then select the models you want to use. Its key or sign-in is stored only on the server, and it can't be viewed after saving.</p>
      <ProviderList onOpen={setOpenId} />
      <ErrorText>{step.error}</ErrorText>
      <div className="flex items-center justify-end gap-2">
        <Button variant="text" disabled={!step.canSkip} onClick={step.finish}>
          Skip for now
        </Button>
        <Button variant="primary" disabled={!step.canContinue} onClick={step.finish}>
          Continue
        </Button>
      </div>
    </StepPage>
  );
}

function StepPage({ title, children }: { title: string; children: ReactNode }) {
  const appName = useAppName();
  return (
    <main className="mx-auto flex min-h-screen max-w-[560px] flex-col gap-4 px-4 py-10">
      <div className="font-display text-lg tracking-[0.3em] uppercase">{appName}</div>
      <p className="text-xs text-muted-foreground">Step 2 of 2</p>
      <h1 className="font-display text-2xl font-bold uppercase leading-snug">{title}</h1>
      {children}
    </main>
  );
}
