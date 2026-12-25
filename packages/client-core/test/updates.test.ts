import { expect, test } from "vitest";
import { type AppUpdater, asksToUpdate, compareVersions, nightlyFeed, offerFor, savedTrackIn, trackHint, UpdateChecker, updateView, versionLine } from "../src/index.ts";

const server = { oldest: 1, current: 2 };
const FEED = "https://github.com/owner/botsman/releases/download/updates/android.json";
const NIGHTLY_FEED = "https://github.com/owner/botsman/releases/download/nightly/android.json";

function updater(latest: { version: string; protocol: number } | undefined, install: () => Promise<void> = async () => {}): AppUpdater {
  return { feed: FEED, installedVersion: async () => "0.2.0", latest: async () => (latest === undefined ? undefined : { ...latest, install }) };
}

test("compares versions by their numbers, not as text", () => {
  expect(compareVersions("0.10.0", "0.9.9")).toBeGreaterThan(0);
  expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
  expect(compareVersions("0.2.0", "0.2.1")).toBeLessThan(0);
});

test("offers the next preview build over the installed one, whatever version its branch states", () => {
  expect(offerFor({ version: "0.0.10-preview+0.2.0.abc1234", protocol: 2 }, "0.0.9-preview+0.2.0.def5678", server)).toBe("available");
  expect(offerFor({ version: "0.0.61-preview+0.2.0.abc1234", protocol: 2 }, "0.0.60-preview+0.3.0.def5678", server)).toBe("available");
  expect(offerFor({ version: "0.0.9-preview+0.2.0.abc1234", protocol: 2 }, "0.0.9-preview+0.2.0.def5678", server)).toBe("none");
});

test("offers a newer build only when the server speaks its protocol", () => {
  expect(offerFor({ version: "0.3.0", protocol: 2 }, "0.2.0", server)).toBe("available");
  expect(offerFor({ version: "0.3.0", protocol: 3 }, "0.2.0", server)).toBe("needs_server");
  expect(offerFor({ version: "0.2.0", protocol: 2 }, "0.2.0", server)).toBe("none");
  expect(offerFor({ version: "0.3.0", protocol: 9 }, "0.2.0", undefined)).toBe("available");
  expect(offerFor({ version: "0.3.0", protocol: 1 }, "0.2.0", { oldest: 2, current: 3 })).toBe("none");
  expect(offerFor(undefined, "0.2.0", server)).toBe("none");
});

test("says when a newer build waits for the server, and offers it once the server is updated", async () => {
  const updates = new UpdateChecker(updater({ version: "0.3.0", protocol: 3 }));
  await updates.check(server);
  expect(updates.state.get()).toEqual({ status: "needs_server" });
  expect(versionLine("Botsman", updates.info.get(), updates.state.get())).toBe("Botsman 0.2.0 · A newer version is available, but your server needs updating first");
  expect(asksToUpdate(updates.state.get(), undefined)).toBe(false);
  expect(updateView(updates.state.get(), "0.2.0", "")).toBeUndefined();
  await updates.check({ oldest: 1, current: 3 });
  expect(updates.state.get()).toEqual({ status: "available", version: "0.3.0" });
});

test("reports an available update, then installs it", async () => {
  let installed = false;
  const updates = new UpdateChecker(updater({ version: "0.3.0", protocol: 1 }, async () => void (installed = true)));
  await updates.check(server);
  expect(updates.state.get()).toEqual({ status: "available", version: "0.3.0" });
  await updates.install();
  expect(installed).toBe(true);
});

test("keeps the reason when an install fails, and reports none when nothing is newer", async () => {
  const failing = new UpdateChecker(updater({ version: "0.3.0", protocol: 1 }, async () => Promise.reject(new Error("The download doesn't match the release"))));
  await failing.check(server);
  await failing.install();
  expect(failing.state.get()).toEqual({ status: "failed", version: "0.3.0", error: "The download doesn't match the release" });

  const current = new UpdateChecker(updater(undefined));
  await current.check(server);
  expect(current.state.get()).toEqual({ status: "none" });
});

test("a check that can't reach the release host changes nothing", async () => {
  const offline = new UpdateChecker({ feed: FEED, installedVersion: async () => "0.2.0", latest: async () => Promise.reject(new Error("offline")) });
  await offline.check(server);
  expect(offline.state.get()).toEqual({ status: "none" });
});

test("checks again on request, finds a build published since, and says when it last checked", async () => {
  let latest: { version: string; protocol: number } | undefined;
  const updates = new UpdateChecker({ feed: FEED, installedVersion: async () => "0.2.0", latest: async () => (latest === undefined ? undefined : { ...latest, install: async () => {} }) });
  await updates.check(server);
  expect(updates.state.get()).toEqual({ status: "none" });
  expect(versionLine("Botsman", updates.info.get(), updates.state.get())).toMatch(/^Botsman 0\.2\.0 · Up to date, checked at /);
  latest = { version: "0.2.1", protocol: 2 };
  await updates.checkNow();
  expect(updates.state.get()).toEqual({ status: "available", version: "0.2.1" });
  expect(versionLine("Botsman", updates.info.get(), updates.state.get())).toBe("Botsman 0.2.0 · Version 0.2.1 is available");
});

test("a failed check says why and keeps any offer it had", async () => {
  let fail = false;
  const updates = new UpdateChecker({
    feed: FEED,
    installedVersion: async () => "0.2.0",
    latest: async () => {
      if (fail) throw new Error("offline");
      return { version: "0.3.0", protocol: 2, install: async () => {} };
    },
  });
  await updates.check(server);
  fail = true;
  await updates.checkNow();
  expect(updates.state.get()).toEqual({ status: "available", version: "0.3.0" });
  expect(updates.info.get().error).toBe("offline");
  expect(versionLine("Botsman", updates.info.get(), updates.state.get())).toBe("Botsman 0.2.0 · Couldn't check: offline");
});

test("the dialog asks once per version: Not now hides it until a newer build", async () => {
  let latest = { version: "0.3.0", protocol: 2 };
  const updates = new UpdateChecker({ feed: FEED, installedVersion: async () => "0.2.0", latest: async () => ({ ...latest, install: async () => {} }) });
  await updates.check(server);
  expect(asksToUpdate(updates.state.get(), updates.declined.get())).toBe(true);
  updates.notNow();
  expect(asksToUpdate(updates.state.get(), updates.declined.get())).toBe(false);
  latest = { version: "0.3.1", protocol: 2 };
  await updates.checkNow();
  expect(asksToUpdate(updates.state.get(), updates.declined.get())).toBe(true);
});

// An app whose feeds each hold one build, and a storage that keeps the track.
function trackedApp(stored: Record<string, string> = {}) {
  const versions: Record<string, string> = { [FEED]: "0.3.0", [NIGHTLY_FEED]: "0.3.1-nightly.20261224.58+abc1234" };
  const read: string[] = [];
  const savedTrack = savedTrackIn({
    get: async (key) => stored[key],
    set: async (key, value) => void (stored[key] = value),
    remove: async (key) => void delete stored[key],
  });
  const latest = async (feed: string) => {
    read.push(feed);
    return { version: versions[feed]!, protocol: 1, install: async () => {} };
  };
  return { stored, read, updates: new UpdateChecker({ feed: FEED, installedVersion: async () => "0.2.0", latest }, savedTrack) };
}

test("choosing nightly saves it and offers the nightly build, and choosing stable goes back to stable builds", async () => {
  const { stored, updates } = trackedApp();
  await updates.check(server);
  expect(updates.state.get()).toEqual({ status: "available", version: "0.3.0" });
  await updates.chooseTrack("nightly");
  expect(updates.state.get()).toEqual({ status: "available", version: "0.3.1-nightly.20261224.58+abc1234" });
  expect(stored).toEqual({ "botsman.track": "nightly" });
  await updates.chooseTrack("stable");
  expect(updates.state.get()).toEqual({ status: "available", version: "0.3.0" });
});

test("the first check already follows the saved track, and an unknown one counts as stable", async () => {
  const nightly = trackedApp({ "botsman.track": "nightly" });
  await nightly.updates.check(server);
  expect(nightly.read).toEqual([NIGHTLY_FEED]);
  const unknown = trackedApp({ "botsman.track": "hourly" });
  await unknown.updates.check(server);
  expect(unknown.read).toEqual([FEED]);
});

test("a new track drops the old track's offer even when its own check fails", async () => {
  const latest = async (feed: string) => {
    if (feed === NIGHTLY_FEED) throw new Error("offline");
    return { version: "0.3.0", protocol: 1, install: async () => {} };
  };
  const updates = new UpdateChecker({ feed: FEED, installedVersion: async () => "0.2.0", latest });
  await updates.check(server);
  await updates.chooseTrack("nightly");
  expect(updates.state.get()).toEqual({ status: "none" });
  expect(updates.info.get().error).toBe("offline");
});

test("the track can't change while a check runs", async () => {
  const { updates } = trackedApp();
  const check = updates.check(server);
  await updates.chooseTrack("nightly");
  await check;
  expect(updates.track.get()).toBe("stable");
});

test("a fork's app has the fork's nightly feed, and a preview app has no tracks", () => {
  expect(nightlyFeed("https://github.com/someone/fork/releases/download/updates/windows.json")).toBe("https://github.com/someone/fork/releases/download/nightly/windows.json");
  expect(nightlyFeed("https://github.com/owner/botsman/releases/download/preview/windows.json")).toBeUndefined();
  expect(nightlyFeed("")).toBeUndefined();
});

test("orders a nightly after the stable release it follows and before the next one", () => {
  const nightly = "0.3.1-nightly.20261224.58+abc1234";
  expect(offerFor({ version: nightly, protocol: 1 }, "0.3.0", server)).toBe("available");
  expect(offerFor({ version: "0.3.1-nightly.20261225.59+def5678", protocol: 1 }, nightly, server)).toBe("available");
  expect(offerFor({ version: "0.3.1", protocol: 1 }, nightly, server)).toBe("available");
  expect(offerFor({ version: "0.3.0", protocol: 1 }, nightly, server)).toBe("none");
});

test("back on stable, a nightly build says it stays until the next stable release", () => {
  expect(trackHint("stable", "0.3.1-nightly.20261224.58+abc1234")).toBe("You keep this nightly build until the next stable release.");
  expect(trackHint("stable", "0.3.0")).toBe("Tested releases only.");
});
