import { expect, test } from "vitest";
import { API, apiPath, AUTH_COOKIE_PATH } from "../src/index.ts";

test("apiPath fills in and encodes each part of a pattern", () => {
  expect(apiPath(API.note, { id: "b1", name: "plans/2026 q1.md" })).toBe("/api/bots/b1/notes/plans%2F2026%20q1.md");
  expect(apiPath(API.providerLoginAnswer, { loginId: "l1" })).toBe("/api/provider-logins/l1/answer");
});

test("the refresh cookie reaches the refresh and logout routes", () => {
  expect(API.refresh.startsWith(`${AUTH_COOKIE_PATH}/`)).toBe(true);
  expect(API.logout.startsWith(`${AUTH_COOKIE_PATH}/`)).toBe(true);
});
