import { type Routine, RoutineLimits } from "@botsman/protocol";
import { useEffect, useMemo, useState } from "react";
import type { ChatController } from "../chat-controller.ts";
import type { ChatItem } from "../chat-items.ts";
import { applyTemplate, blankDraft, deviceTimeZone, draftFromRoutine, draftProblem, draftToCreate, draftToUpdate, type RoutineDraft, schedulePreview, toggleCron, toggleDay } from "../routine-form.ts";
import { foldedError, pauseLabel, routineCard, routineGroups, runRow, scheduleLabel } from "../routines-view.ts";
import { useBotsmanClient } from "./client-context.tsx";
import { useAction } from "./use-action.ts";
import { useLoaded } from "./use-loaded.ts";
import { useNow } from "./use-now.ts";
import { useBots, useServerState, useStore } from "./use-server-state.ts";

// Every routine under its bot, or one bot's routines when `botId` is given, with the page's wording.
export function useRoutines(botId?: string) {
  const { routines, status } = useServerState();
  const bots = useBots();
  const groups = useMemo(() => routineGroups(routines, bots).filter((group) => botId === undefined || group.bot.id === botId), [routines, bots, botId]);
  const empty = status !== "loading" && groups.length === 0;
  const allBots = botId === undefined;
  return {
    groups,
    empty,
    showBotNames: allBots,
    title: allBots ? "All routines" : "Routines",
    subtitle: allBots ? "All bots" : (bots.find((bot) => bot.id === botId)?.name ?? ""),
    lede: allBots ? "Every bot's routines. A run posts its result into that bot's chat, and can also raise an alert." : "Results post into this bot's chat.",
    emptyText: allBots ? "No routines yet. A routine runs a prompt on a schedule and posts its result into the bot's chat." : "No routines yet.",
  };
}

export function useRoutine(routineId: string): Routine | undefined {
  return useServerState().routines.find((routine) => routine.id === routineId);
}

// A routine's buttons: pause or resume, with its label or undefined when it has neither, and run now.
export function useRoutineActions(routine: Routine) {
  const client = useBotsmanClient();
  const pause = useAction(() => (routine.status === "paused" ? client.resumeRoutine(routine.id) : client.pauseRoutine(routine.id)));
  const runNow = useAction(() => client.runRoutine(routine.id));
  return { pause, pauseLabel: pauseLabel(routine), runNow, error: pause.error ?? runNow.error, canRunNow: !routine.running };
}

// A failed run's card in the chat: its error, folded while it is long, and Run again while the routine still exists.
export function useRoutineFailure(routineId: string, text: string) {
  const client = useBotsmanClient();
  const routine = useRoutine(routineId);
  const [open, setOpen] = useState(false);
  const runAgain = useAction(() => client.runRoutine(routineId));
  const folded = foldedError(text);
  return {
    error: open ? text : (folded ?? text),
    foldLabel: folded === undefined ? undefined : open ? "Show less" : "Show more",
    toggleFold: () => setOpen((current) => !current),
    runAgain,
    showsRunAgain: routine !== undefined,
    canRunAgain: routine?.running === false && !runAgain.busy,
  };
}

// A routine card's text, kept current with the bot list.
export function useRoutineCard(routine: Routine) {
  const bots = useBots();
  return useMemo(() => routineCard(routine, bots), [routine, bots]);
}

// The new or edit routine form. A new routine starts on `botId`, or on the main bot.
export function useRoutineForm(routine: Routine | undefined, botId: string | undefined, onSaved: (routine: Routine) => void) {
  const client = useBotsmanClient();
  const bots = useBots();
  const now = useNow(30_000);
  const [draft, setDraft] = useState<RoutineDraft>(() => (routine === undefined ? blankDraft(botId ?? bots[0]?.id ?? "", deviceTimeZone(), Date.now()) : draftFromRoutine(routine, Date.now())));
  const change = (fields: Partial<RoutineDraft>) => setDraft((current) => ({ ...current, ...fields }));
  const save = useAction(async () => onSaved(routine === undefined ? await client.createRoutine(draftToCreate(draft)) : await client.updateRoutine(routine.id, draftToUpdate(draft))));
  const problem = draftProblem(draft, now);
  const preview = schedulePreview(draft, now);
  return {
    draft,
    change,
    bots,
    isNew: routine === undefined,
    template: (templateId: string) => setDraft((current) => applyTemplate(current, templateId)),
    toggleDay: (day: number) => setDraft((current) => toggleDay(current, day)),
    toggleCron: () => setDraft((current) => toggleCron(current)),
    cronLabel: draft.cronOn ? "Hide cron" : "Advanced: cron",
    preview,
    // Why Save is off, unless the schedule line already says it.
    saveHint: problem === preview ? undefined : problem,
    limits: RoutineLimits,
    save,
    canSave: problem === undefined && !save.busy,
  };
}

// Deleting a routine, after the owner confirms.
export function useDeleteRoutine(routine: Routine, onDeleted: () => void) {
  const client = useBotsmanClient();
  const [asking, setAsking] = useState(false);
  const remove = useAction(async () => {
    await client.deleteRoutine(routine.id);
    onDeleted();
  });
  const question = `Delete ${routine.name}? Its history goes too, and a run in progress stops without posting.`;
  return { asking, setAsking, question, remove: () => void remove.run(), busy: remove.busy, error: remove.error };
}

// A routine's history, newest first, and what to say when it has no runs. It loads again whenever the routine's last
// run changes.
export function useRoutineRuns(routine: Routine | undefined) {
  const client = useBotsmanClient();
  const last = routine?.lastRun;
  const loaded = useLoaded(() => (routine === undefined ? Promise.resolve([]) : client.routineRuns(routine.id)), [client, routine?.id, last?.id, last?.outcome]);
  const rows = useMemo(() => (routine === undefined ? [] : (loaded.value ?? []).map((run) => runRow(run, routine.timeZone))), [loaded.value, routine]);
  const subtitle = routine === undefined ? "" : `History · ${scheduleLabel(routine.schedule)}`;
  const loading = loaded.value === undefined && loaded.error === undefined;
  return { rows, subtitle, loading, emptyText: !loading && rows.length === 0 ? "No runs yet." : undefined, error: loaded.error };
}

// A message to show in a chat, such as what a routine posted: earlier history loads until it is there.
// `index` is its place among the chat's items once shown, and `missing` holds when the chat no longer has it, such as
// after the chat was cleared.
export function useFocusMessage(chat: ChatController, messageId: string | undefined, items: readonly ChatItem[]) {
  const status = useStore(chat.state).status;
  const [found, setFound] = useState<boolean>();
  useEffect(() => {
    if (messageId === undefined || status !== "ready") return;
    let current = true;
    void chat.findMessage(messageId).then((shown) => current && setFound(shown));
    return () => {
      current = false;
    };
  }, [chat, messageId, status]);
  const index = found === true ? items.findIndex((item) => item.id === messageId) : -1;
  return { found: found === true, index, missing: found === false ? "That message is no longer in the chat." : undefined };
}
