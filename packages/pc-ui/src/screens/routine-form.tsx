import { FREQUENCIES, ROUTINE_TEMPLATES, type Routine, WEEK_DAYS } from "@botsman/client-core";
import { useDeleteRoutine, useRoutine, useRoutineActions, useRoutineForm } from "@botsman/client-core/react";
import { ErrorText, Page, Segmented, ToggleRow } from "../components/page.tsx";
import { Button } from "../components/ui/button.tsx";
import { Field } from "../components/ui/field.tsx";
import { routineRunsHref, routinesHref } from "../use-route.ts";

type Form = ReturnType<typeof useRoutineForm>;

// A new routine, on `botId` when given.
export function NewRoutineScreen({ botId }: { botId?: string | undefined }) {
  const back = routinesHref(botId);
  return (
    <Page title="New routine" subtitle="Runs a prompt on a schedule" back={back}>
      <RoutineForm routine={undefined} botId={botId} back={back} />
    </Page>
  );
}

// A saved routine's form, with Pause, Run now, History, and Delete.
export function EditRoutineScreen({ routineId }: { routineId: string }) {
  const routine = useRoutine(routineId);
  if (routine === undefined) return <p className="p-6 text-muted-foreground">That routine is gone.</p>;
  const back = routinesHref(routine.botId);
  return (
    <Page title="Edit routine" subtitle={routine.name} back={back}>
      <RoutineForm routine={routine} botId={routine.botId} back={back} />
      <RoutineTools routine={routine} back={back} />
    </Page>
  );
}

function RoutineForm({ routine, botId, back }: { routine: Routine | undefined; botId: string | undefined; back: string }) {
  const form = useRoutineForm(routine, botId, () => (window.location.hash = back));
  const { draft, change } = form;
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void form.save.run();
      }}
    >
      {form.isNew ? <Templates form={form} /> : null}
      <BotChoice form={form} />
      <Field label="Name" value={draft.name} maxLength={form.limits.name} onChange={(event) => change({ name: event.target.value })} />
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="font-medium">Instructions</span>
        <textarea rows={5} maxLength={form.limits.prompt} className="rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:border-ring" value={draft.prompt} onChange={(event) => change({ prompt: event.target.value })} />
        <span className="text-xs text-muted-foreground">Each run starts fresh, with only these instructions. Its final reply is posted into the bot's chat.</span>
      </label>
      <ScheduleFields form={form} />
      <Choices form={form} />
      {form.saveHint === undefined ? null : <p className="text-xs text-muted-foreground">{form.saveHint}</p>}
      <ErrorText>{form.save.error}</ErrorText>
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={!form.canSave}>
          Save
        </Button>
        <a href={back} className="rounded-lg px-3 py-1.5 text-sm font-semibold hover:bg-accent">
          Cancel
        </a>
      </div>
    </form>
  );
}

function Templates({ form }: { form: Form }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">Templates</span>
      <div className="flex flex-wrap gap-2">
        {ROUTINE_TEMPLATES.map((template) => (
          <Button key={template.id} onClick={() => form.template(template.id)}>
            {template.name}
          </Button>
        ))}
      </div>
    </div>
  );
}

// The bot a new routine runs on. A saved routine keeps its bot.
function BotChoice({ form }: { form: Form }) {
  if (!form.isNew) return null;
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      <span className="font-medium">Bot</span>
      <select className="rounded-lg border border-input bg-background px-3 py-2 text-sm" value={form.draft.botId} onChange={(event) => form.change({ botId: event.target.value })}>
        {form.bots.map((bot) => (
          <option key={bot.id} value={bot.id}>
            {bot.name}
          </option>
        ))}
      </select>
    </label>
  );
}

// How often, the time, the days or date, or a cron expression, and when it runs next.
function ScheduleFields({ form }: { form: Form }) {
  const { draft, change } = form;
  return (
    <div className="flex flex-col gap-3">
      <span className="text-sm font-medium">Schedule</span>
      {draft.cronOn ? (
        <Field label="Cron expression" spellCheck={false} maxLength={form.limits.cron} value={draft.cron} hint="Minute, hour, day of month, month, day of week. This expression is what gets saved." onChange={(event) => change({ cron: event.target.value })} />
      ) : (
        <PlainSchedule form={form} />
      )}
      <p role="status" className="text-xs text-muted-foreground">
        {form.preview}
      </p>
      <Button variant="text" className="self-start" onClick={form.toggleCron}>
        {draft.cronOn ? "Hide cron" : "Advanced: cron"}
      </Button>
      <Field label="Time zone" spellCheck={false} maxLength={form.limits.timeZone} value={draft.timeZone} hint="Times are on this clock. New routines start with this device's time zone." onChange={(event) => change({ timeZone: event.target.value })} />
    </div>
  );
}

function PlainSchedule({ form }: { form: Form }) {
  const { draft, change } = form;
  return (
    <>
      <Segmented label="How often" options={FREQUENCIES} value={draft.frequency} onChange={(frequency) => change({ frequency })} />
      <Field label="Time" type="time" value={draft.time} onChange={(event) => change({ time: event.target.value })} />
      {draft.frequency === "weekly" ? <DayPicker form={form} /> : null}
      {draft.frequency === "once" ? <Field label="Date" type="date" value={draft.date} onChange={(event) => change({ date: event.target.value })} /> : null}
    </>
  );
}

function DayPicker({ form }: { form: Form }) {
  return (
    <div role="group" aria-label="Days" className="flex gap-1.5">
      {WEEK_DAYS.map((entry) => {
        const on = form.draft.days.includes(entry.day);
        return (
          <button key={entry.day} type="button" aria-label={entry.short} aria-pressed={on} onClick={() => form.toggleDay(entry.day)} className={`size-9 rounded-lg border text-sm font-semibold ${on ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-accent"}`}>
            {entry.letter}
          </button>
        );
      })}
    </div>
  );
}

// The alert and memory switches.
function Choices({ form }: { form: Form }) {
  const { draft, change } = form;
  return (
    <>
      <ToggleRow title="Alert" detail="Every result posts into the bot's chat. The alert also notifies you on your devices." on={draft.alert} onChange={(alert) => change({ alert })} />
      <ToggleRow title="Load the memory files" detail="Off runs with the instructions only. On also loads the four memory files." on={draft.memory} onChange={(memory) => change({ memory })} />
    </>
  );
}

// A saved routine's other buttons.
function RoutineTools({ routine, back }: { routine: Routine; back: string }) {
  const { pause, runNow, error, canRunNow } = useRoutineActions(routine);
  return (
    <div className="flex flex-col gap-2 border-t border-border pt-4">
      <div className="flex flex-wrap gap-2">
        <Button disabled={pause.busy} onClick={() => void pause.run()}>
          {routine.status === "paused" ? "Resume" : "Pause"}
        </Button>
        <Button disabled={!canRunNow || runNow.busy} onClick={() => void runNow.run()}>
          Run now
        </Button>
        <a href={routineRunsHref(routine.id)} className="rounded-lg border border-border px-3 py-1.5 text-sm font-semibold hover:bg-accent">
          History
        </a>
      </div>
      <ErrorText>{error}</ErrorText>
      <DeleteRoutine routine={routine} back={back} />
    </div>
  );
}

function DeleteRoutine({ routine, back }: { routine: Routine; back: string }) {
  const { asking, setAsking, question, remove, busy, error } = useDeleteRoutine(routine, () => (window.location.hash = back));
  if (!asking)
    return (
      <Button variant="danger" className="self-start" onClick={() => setAsking(true)}>
        Delete routine
      </Button>
    );
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-destructive p-3 text-sm">
      <p>{question}</p>
      <ErrorText>{error}</ErrorText>
      <div className="flex gap-2">
        <Button variant="danger" disabled={busy} onClick={remove}>
          Delete
        </Button>
        <Button variant="text" onClick={() => setAsking(false)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
