import type { Health } from "@botsman/protocol";
import { expect, test } from "vitest";
import { buildEdition, dashboardEdition } from "../src/index.ts";

const health = (version: string, preview?: boolean): Health => ({ ok: true, version, preview, protocol: { oldest: 1, current: 1 }, sandbox: { ok: true, reason: null } });

test("a build's version says its edition", () => {
  expect(buildEdition("0.3.1")).toBe("stable");
  expect(buildEdition("0.3.2-nightly.20261226.57+abc1234")).toBe("nightly");
  expect(buildEdition("0.0.42-preview+0.3.1.abc1234")).toBe("preview");
});

test("the dashboard has its server's edition, whatever version a preview server runs", () => {
  expect(dashboardEdition(health("0.3.1"))).toBe("stable");
  expect(dashboardEdition(health("0.3.2-nightly.20261226.57+abc1234", false))).toBe("nightly");
  expect(dashboardEdition(health("0.3.1", true))).toBe("preview");
});
