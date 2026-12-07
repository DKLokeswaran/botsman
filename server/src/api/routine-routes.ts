import { IdParams, type Ok, type Routine, RoutineCreate, type RoutineList, RoutineListQuery, type RoutineRun, type RoutineRunList, RoutineUpdate } from "@botsman/protocol";
import type { FastifyInstance } from "fastify";
import type { Services } from "../services.ts";

export function registerRoutineRoutes(app: FastifyInstance, services: Services): void {
  const { routines } = services;

  // Routines of every live bot, or of one.
  app.get<{ Querystring: RoutineListQuery }>("/api/routines", { schema: { querystring: RoutineListQuery } }, async (request): Promise<RoutineList> => ({ routines: routines.list(request.query.botId) }));

  app.post<{ Body: RoutineCreate }>("/api/routines", { schema: { body: RoutineCreate } }, async (request): Promise<Routine> => routines.create(request.body));

  app.get<{ Params: IdParams }>("/api/routines/:id", { schema: { params: IdParams } }, async (request): Promise<Routine> => routines.get(request.params.id));

  app.patch<{ Params: IdParams; Body: RoutineUpdate }>("/api/routines/:id", { schema: { params: IdParams, body: RoutineUpdate } }, async (request): Promise<Routine> => routines.update(request.params.id, request.body));

  app.delete<{ Params: IdParams }>("/api/routines/:id", { schema: { params: IdParams } }, async (request): Promise<Ok> => {
    await routines.delete(request.params.id);
    return { ok: true };
  });

  app.post<{ Params: IdParams }>("/api/routines/:id/pause", { schema: { params: IdParams } }, async (request): Promise<Routine> => routines.pause(request.params.id));

  app.post<{ Params: IdParams }>("/api/routines/:id/resume", { schema: { params: IdParams } }, async (request): Promise<Routine> => routines.resume(request.params.id));

  // Runs the routine once, now. Its result posts into the bot's chat like any other run.
  app.post<{ Params: IdParams }>("/api/routines/:id/run", { schema: { params: IdParams } }, async (request): Promise<RoutineRun> => routines.runNow(request.params.id));

  // The routine's runs, newest first.
  app.get<{ Params: IdParams }>("/api/routines/:id/runs", { schema: { params: IdParams } }, async (request): Promise<RoutineRunList> => ({ runs: routines.runs(request.params.id) }));
}
