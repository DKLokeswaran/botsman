import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LatestRelease, manifestVersion } from "../../src/release/latest-release.ts";
import { PRODUCT, readProduct, SERVER_VERSION } from "../../src/release/product.ts";

describe("server releases", () => {
  it("reads the version from a manifest, and ignores anything that isn't a release version", () => {
    expect(manifestVersion({ version: "0.10.0", url: "https://example.com" }, "stable")).toBe("0.10.0");
    for (const manifest of [null, {}, { version: 3 }, { version: "1.0.0-rc" }, "0.2.0"]) expect(manifestVersion(manifest, "stable")).toBeUndefined();
  });

  it("takes a nightly build only on the nightly track, which also takes stable releases", () => {
    const nightly = { version: "0.3.1-nightly.20261224.58+abc1234" };
    expect(manifestVersion(nightly, "nightly")).toBe(nightly.version);
    expect(manifestVersion(nightly, "stable")).toBeUndefined();
    expect(manifestVersion({ version: "0.4.0" }, "nightly")).toBe("0.4.0");
    expect(manifestVersion({ version: "0.3.1-nightly.x; id" }, "nightly")).toBeUndefined();
  });

  it("keeps the last answer when a check fails or finds no release", async () => {
    const answers = [async () => "0.2.0", async () => Promise.reject(new Error("offline")), async () => undefined];
    const latest = new LatestRelease(() => answers.shift()!());
    for (let check = 0; check < 3; check += 1) await latest.check("owner/botsman", "stable");
    expect(answers).toHaveLength(0);
    expect(latest.version).toBe("0.2.0");
  });

  it("reads its own version from server/package.json", () => {
    expect(SERVER_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("reads what an installed server says about itself, and nothing from a checkout", () => {
    const folder = mkdtempSync(path.join(tmpdir(), "botsman-product-"));
    const product = { version: "0.3.0", repository: "owner/botsman", commit: "abc1234", branch: "fix-login" };
    writeFileSync(path.join(folder, "product.json"), JSON.stringify(product));
    expect(readProduct(folder)).toEqual(product);
    expect(PRODUCT).toBeUndefined();
    rmSync(folder, { recursive: true });
  });
});
