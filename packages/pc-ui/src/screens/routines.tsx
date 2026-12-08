import type { Routine, RoutineCard, RoutineGroup } from "@botsman/client-core";
import { useRoutineActions, useRoutineCard, useRoutineRuns, useRoutines, useRoutine } from "@botsman/client-core/react";
import { ErrorText, Page } from "../components/page.tsx";
import { Button } from "../components/ui/button.tsx";
import { botInfoHref, chatHref, editRoutineHref, newRoutineHref, routineRunsHref, routinesHref } from "../use-route.ts";

// Every bot's routines under its name, or one bot's routines when `botId` is given.
export function RoutinesScreen({ botId }: { botId?: string }) {
  const { groups, empty, emptyText, title, subtitle, lede, showBotNames } = useRoutines(botId);
  return (
    <Page title={title} subtitle={subtitle} back={botId === undefined ? "#/" : botInfoHref(botId)}>
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">{lede}</p>
        <a href={newRoutineHref(botId)} className="shrink-0 rounded-lg bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground hover:opacity-90">
          New routine
        </a>
      </div>
      {empty ? <p className="text-sm text-muted-foreground">{emptyText}</p> : null}
      {groups.map((group) => (
        <BotRoutines key={group.bot.id} group={group} showName={showBotNames} />
      ))}
    </Page>
  );
}

function BotRoutines({ group, showName }: { group: RoutineGroup; showName: boolean }) {
  return (
    <div className="flex flex-col gap-3">
      {showName ? <h2 className="pt-2 text-sm font-semibold text-primary">{group.bot.name}</h2> : null}
      {group.cards.map((card) => (
        <RoutineCardView key={card.routine.id} routine={card.routine} />
      ))}
    </div>
  );
}

// One routine: its schedule and choices, when it runs next, its last run, and its buttons.
function RoutineCardView({ routine }: { routine: Routine }) {
  const card = useRoutineCard(routine);
  return (
    <article className="flex flex-col gap-2 rounded-lg border border-border px-3 py-3">
      <div className="flex flex-wrap items-baseline gap-2">
        <h3 className="text-sm font-semibold">{routine.name}</h3>
        {card.tag === undefined ? null : <span className="rounded bg-muted px-1.5 text-xs font-semibold">{card.tag}</span>}
        {card.createdBy === undefined ? null : <span className="rounded border border-border px-1.5 text-xs text-muted-foreground">{card.createdBy}</span>}
      </div>
      <CardLines card={card} />
      <RoutineButtons routine={routine} />
    </article>
  );
}

function CardLines({ card }: { card: RoutineCard }) {
  return (
    <div className="flex flex-col text-xs text-muted-foreground">
      <span>{card.schedule}</span>
      <span>{card.details}</span>
      <span>{card.next}</span>
      {card.lastRun === undefined ? null : <span>{card.lastRun}</span>}
    </div>
  );
}

// Pause or Resume unless finished, Run now, Edit, and History.
function RoutineButtons({ routine }: { routine: Routine }) {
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
        <a href={editRoutineHref(routine.id)} className="rounded-lg border border-border px-3 py-1.5 text-sm font-semibold hover:bg-accent">
          Edit
        </a>
        <a href={routineRunsHref(routine.id)} className="rounded-lg border border-border px-3 py-1.5 text-sm font-semibold hover:bg-accent">
          History
        </a>
      </div>
      <ErrorText>{error}</ErrorText>
    </>
  );
}

// A routine's last runs, newest first. A posted result opens at its message in the chat.
export function RoutineRunsScreen({ routineId }: { routineId: string }) {
  const routine = useRoutine(routineId);
  const { rows, subtitle, loading, emptyText, error } = useRoutineRuns(routine);
  if (routine === undefined) return <p className="p-6 text-muted-foreground">That routine is gone.</p>;
  return (
    <Page title={routine.name} subtitle={subtitle} back={routinesHref(routine.botId)}>
      <p className="text-sm text-muted-foreground">The last 100 runs. Open shows a posted result in the bot's chat.</p>
      <ErrorText>{error}</ErrorText>
      {loading ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
      {emptyText === undefined ? null : <p className="text-sm text-muted-foreground">{emptyText}</p>}
      {rows.map((row) => (
        <div key={row.id} className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5">
          <span className="min-w-0">
            <span className={`block text-sm font-semibold ${row.failed ? "text-destructive" : ""}`}>{row.title}</span>
            <span className="block text-xs text-muted-foreground">{row.when}</span>
            {row.detail === undefined ? null : <span className="block text-xs text-muted-foreground">{row.detail}</span>}
            {row.stats === undefined ? null : <span className="block text-xs text-muted-foreground">{row.stats}</span>}
          </span>
          {row.messageId === undefined ? null : (
            <a href={chatHref(routine.botId, row.messageId)} className="shrink-0 text-sm font-semibold text-primary hover:underline">
              Open in chat
            </a>
          )}
        </div>
      ))}
    </Page>
  );
}
