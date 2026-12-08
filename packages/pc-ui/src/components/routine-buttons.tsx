import type { Routine } from "@botsman/client-core";
import { useRoutineActions } from "@botsman/client-core/react";
import { editRoutineHref, routineRunsHref } from "../use-route.ts";
import { ErrorText } from "./page.tsx";
import { Button } from "./ui/button.tsx";

const LINK = "rounded-lg border border-border px-3 py-1.5 text-sm font-semibold hover:bg-accent";

// A routine's buttons: Pause or Resume unless finished, Run now, Edit when `withEdit`, and History.
export function RoutineButtons({ routine, withEdit }: { routine: Routine; withEdit: boolean }) {
  const { pause, pauseLabel, runNow, error, canRunNow } = useRoutineActions(routine);
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {pauseLabel !== undefined && (
          <Button disabled={pause.busy} onClick={() => void pause.run()}>
            {pauseLabel}
          </Button>
        )}
        <Button disabled={!canRunNow || runNow.busy} onClick={() => void runNow.run()}>
          Run now
        </Button>
        {withEdit && (
          <a href={editRoutineHref(routine.id)} className={LINK}>
            Edit
          </a>
        )}
        <a href={routineRunsHref(routine.id)} className={LINK}>
          History
        </a>
      </div>
      <ErrorText>{error}</ErrorText>
    </>
  );
}
