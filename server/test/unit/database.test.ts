import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { BotRegistry } from "../../src/bots/bot-registry.ts";
import { ModelSelectionStore } from "../../src/providers/model-selection.ts";
import { openDatabase } from "../../src/store/database.ts";
import { tempRoot } from "../helpers.ts";

const BEFORE_SELECTED_MODELS = 6;

let root: ReturnType<typeof tempRoot>;

beforeEach(() => void (root = tempRoot()));
afterEach(() => root.cleanup());

it("starts an updated server with the models its bots and chats use selected", () => {
  const file = path.join(root.root, "server.db");
  const old = openDatabase(file);
  const bots = new BotRegistry(old);
  const create = (id: string, modelId: string | null) =>
    bots.create(id, { name: id, description: "", isMain: false, defaultModel: modelId === null ? null : { provider: "script", modelId }, folder: root.home });
  create("default-model", "default");
  create("same-model", "default");
  bots.setChatSettings(create("chat-model", null).id, { provider: "script", modelId: "chat" }, undefined);
  create("no-model", null);
  bots.markDeleted(create("deleted-bot", "deleted").id);
  old.exec(`DROP TABLE selected_models; DROP TABLE model_lists; DROP TABLE provider_model_settings; PRAGMA user_version = ${BEFORE_SELECTED_MODELS}`);
  old.close();

  const updated = openDatabase(file);
  expect([...new ModelSelectionStore(updated, () => undefined).selected("script")].sort()).toEqual(["chat", "default"]);
  updated.close();
});
