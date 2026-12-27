import { API, ApiKeyRequest, IdParams, LoginAnswer, LoginParams, type ModelList, ModelSelectionUpdate, type Ok, type ProviderList, type ProviderLogin } from "@botsman/protocol";
import type { FastifyInstance } from "fastify";
import type { Services } from "../services.ts";

// Keys and sign-ins are stored only on the server; nothing here ever returns a secret.
export function registerProviderRoutes(app: FastifyInstance, services: Services): void {
  const { catalog, logins } = services;

  app.get(API.providers, async (): Promise<ProviderList> => ({ providers: await catalog.list() }));

  app.get(API.models, async (): Promise<ModelList> => ({ models: await catalog.connectedModels() }));

  app.put<{ Params: IdParams; Body: ApiKeyRequest }>(API.providerKey, { schema: { params: IdParams, body: ApiKeyRequest } }, async (request): Promise<Ok> => {
    await catalog.saveApiKey(request.params.id, request.body.key.trim());
    return { ok: true };
  });

  app.patch<{ Params: IdParams; Body: ModelSelectionUpdate }>(API.providerModels, { schema: { params: IdParams, body: ModelSelectionUpdate } }, async (request): Promise<Ok> => {
    catalog.selectModels(request.params.id, request.body);
    return { ok: true };
  });

  app.delete<{ Params: IdParams }>(API.provider, { schema: { params: IdParams } }, async (request): Promise<Ok> => {
    await catalog.disconnect(request.params.id);
    return { ok: true };
  });

  app.post<{ Params: IdParams }>(API.providerLogin, { schema: { params: IdParams } }, async (request): Promise<ProviderLogin> => logins.start(request.params.id));

  app.get<{ Params: LoginParams }>(API.providerLoginStatus, { schema: { params: LoginParams } }, async (request): Promise<ProviderLogin> => logins.get(request.params.loginId));

  app.post<{ Params: LoginParams; Body: LoginAnswer }>(API.providerLoginAnswer, { schema: { params: LoginParams, body: LoginAnswer } }, async (request): Promise<ProviderLogin> =>
    logins.answer(request.params.loginId, request.body.promptId, request.body.value),
  );

  app.post<{ Params: LoginParams }>(API.providerLoginCancel, { schema: { params: LoginParams } }, async (request): Promise<ProviderLogin> => logins.cancel(request.params.loginId));
}
