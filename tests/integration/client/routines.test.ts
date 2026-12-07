import { afterAll, beforeAll, expect, it } from "vitest";
import { chatItems, routineCard, runRow } from "@botsman/client-core";
import { type Rig, startRig, until } from "../real-server.ts";

let rig: Rig;
let mainId: string;

beforeAll(async () => {
  rig = await startRig();
  mainId = (await until(rig.client.server, (state) => state.status === "ready")).bots[0]!.id;
});

afterAll(() => rig.stop());

it("keeps a routine current from the server, and draws its result in the bot's chat", async () => {
  const chat = rig.client.chat(mainId);
  const stopWatching = chat.watch();
  const created = await rig.client.createRoutine({ botId: mainId, name: "Brief", prompt: "routine says hi", schedule: { kind: "daily", time: "07:00" }, timeZone: "Asia/Kolkata" });
  const listed = await until(rig.client.server, (state) => state.routines.some((routine) => routine.id === created.id));
  expect(routineCard(listed.routines[0]!, listed.bots)).toMatchObject({ schedule: "Daily · 07:00", details: "Alert on · Memory off · Asia/Kolkata", tag: undefined });

  await rig.client.runRoutine(created.id);
  const finished = await until(rig.client.server, (state) => state.routines.find((routine) => routine.id === created.id)?.lastRun?.outcome === "succeeded");
  const lastRun = finished.routines.find((routine) => routine.id === created.id)!.lastRun!;
  expect(runRow(lastRun, "Asia/Kolkata")).toMatchObject({ title: "Posted", detail: "Run now" });

  const shown = await until(chat.state, (state) => state.messages.some((message) => message.id === lastRun.messageId));
  expect(chatItems(shown, mainId).at(-1)).toMatchObject({ kind: "routine", name: "Brief", text: "echo: routine says hi" });
  expect((await rig.client.routineRuns(created.id)).map((run) => run.outcome)).toEqual(["succeeded"]);

  await rig.client.deleteRoutine(created.id);
  await until(rig.client.server, (state) => state.routines.length === 0);
  stopWatching();
});
